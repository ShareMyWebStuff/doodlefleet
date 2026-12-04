import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import sharp from "sharp";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createTestDatabase } from "./helpers/database";

test("PP050 additive lifecycle migration preserves legacy drafts and catalogue identity with zero schema drift", { timeout: 120_000 }, async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261204170000_digital_file_packs" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: randomUUID(), name: "Existing Kingfisher merchant", email: `impact-migration-${randomUUID()}@example.test`, emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), draft = await createDraftRepository(database.prisma).create(actor, workspace.id, { title: "Existing Kingfisher draft" });
  const original = await database.prisma.listing.findUniqueOrThrow({ where: { id: draft.id } }), artworkId = randomUUID(), productId = randomUUID(), at = new Date("2026-12-03T07:00:00Z");
  await database.prisma.$executeRaw`INSERT INTO artworks (id,workspace_id,title,creator_id,creator_name,created_at,updated_at) VALUES (${artworkId},${workspace.id},'Existing master',${actor.id},${actor.name},${at},${at})`;
  const bytes = await sharp({ create: { width: 24, height: 30, channels: 4, background: { r: 50, g: 120, b: 170, alpha: 0.7 } } }).png().toBuffer(), sha256 = createHash("sha256").update(bytes).digest("hex"), versionId = randomUUID(), uploadId = randomUUID(), objectKey = `artwork-versions/${workspace.id}/${artworkId}/${versionId}/master`;
  await database.prisma.artworkUpload.create({ data: { id: uploadId, artworkId, workspaceId: workspace.id, requestKey: randomUUID(), versionId, stagingKey: `artwork-staging/${workspace.id}/${artworkId}/${uploadId}`, finalKey: objectKey, filename: "Existing-master.png", contentType: "image/png", byteSize: bytes.length, uploaderId: actor.id, uploaderName: actor.name, status: "processing", operationId: randomUUID(), operationExpiresAt: new Date(at.getTime() + 300_000), expiresAt: new Date(at.getTime() + 600_000), createdAt: at } });
  await database.prisma.artworkVersion.create({ data: { id: versionId, artworkId, workspaceId: workspace.id, uploadId, number: 1, objectKey, filename: "Existing-master.png", contentType: "image/png", byteSize: bytes.length, width: 24, height: 30, sha256, hasAlpha: true, uploaderId: actor.id, uploaderName: actor.name, createdAt: at } });
  await database.prisma.artworkUpload.update({ where: { id: uploadId }, data: { status: "completed", operationId: null, operationExpiresAt: null, completedAt: at } });
  await database.prisma.$executeRaw`INSERT INTO products (id,workspace_id,source_artwork_id,name,type,request_key,request_fingerprint,creator_id,creator_name,created_at,updated_at) VALUES (${productId}::uuid,${workspace.id},${artworkId},'Existing physical print','physical',${randomUUID()}::uuid,${"a".repeat(64)},${actor.id},${actor.name},${at},${at})`;
  await database.migrate(); await database.migrate();
  assert.deepEqual(await database.prisma.listing.findUniqueOrThrow({ where: { id: draft.id } }), original);
  const product = await database.prisma.product.findUniqueOrThrow({ where: { id: productId } }); assert.equal(product.name, "Existing physical print"); assert.equal(product.status, "active"); assert.equal(product.retiredAt, null);
  const artwork = await database.prisma.artwork.findUniqueOrThrow({ where: { id: artworkId } }); assert.equal(artwork.currentVersionId, versionId); assert.equal((await database.prisma.artworkVersion.findUniqueOrThrow({ where: { id: versionId } })).sha256, sha256);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
