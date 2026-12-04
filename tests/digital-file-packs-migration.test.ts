import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createTestDatabase } from "./helpers/database";

test("PP049 additive migration preserves existing listing identity and agrees with the generated schema", { timeout: 120_000 }, async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261204160000_scheduled_listing_updates" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: randomUUID(), name: "Existing Kingfisher seller", email: `digital-pack-migration-${randomUUID()}@example.test`, emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), legacy = await createDraftRepository(database.prisma).create(actor, workspace.id, { title: "Existing title-only Kingfisher draft" });
  const before = await database.prisma.listing.findUniqueOrThrow({ where: { id: legacy.id } });
  await database.migrate(); await database.migrate();
  assert.deepEqual(await database.prisma.listing.findUniqueOrThrow({ where: { id: legacy.id } }), before);
  assert.equal(await database.prisma.digitalFilePack.count(), 0); assert.equal(await database.prisma.digitalFileDelivery.count(), 0);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
