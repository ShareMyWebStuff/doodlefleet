import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createArtworkService } from "../lib/artwork/service";
import { createGovernanceRetention } from "../lib/governance/retention";
import { createTestDatabase } from "./helpers/database";
import { renderFixtureStorage } from "./helpers/render-storage";

const DAY = 86_400_000;
test("PP042 disposal boundaries protect recovering, leased, foreign and previously deleted staging files", { timeout: 180_000 }, async (t) => {
  const database = await createTestDatabase(); t.after(() => database.close());
  async function person(name: string) { return database.prisma.user.create({ data: { id: randomUUID(), name, email: `${randomUUID()}@example.test`, role: "seller", emailVerified: true, banned: false } }); }
  const owner = await person("Retention boundary merchant"), other = await person("Other merchant");
  const workspace = await resolvePersonalWorkspace(database.prisma, owner), foreignWorkspace = await resolvePersonalWorkspace(database.prisma, other);
  const store = renderFixtureStorage(); let instant = new Date("2026-01-01T12:00:00Z"); const now = () => new Date(instant);
  const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now });
  const retention = createGovernanceRetention({ database: database.prisma, storage: store.storage, now });
  async function upload(actor: typeof owner, wid: string) {
    const pending = await artwork.beginUpload(actor, wid, { title: "Boundary staging fixture", filename: "pending.png", contentType: "image/png", byteSize: 4, requestKey: randomUUID() });
    return { ...pending, objectKey: store.upload(pending.upload.url, Buffer.from([1, 2, 3, 4])) };
  }
  const pending = await upload(owner, workspace.id), foreign = await upload(other, foreignWorkspace.id);
  const input = () => ({ dataClass: "abandoned_artwork_uploads", requestKey: randomUUID() });
  const preview = () => retention.preview(owner, workspace.id, input());
  const policy = (days: number) => retention.savePolicy(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", days, requestKey: randomUUID() });
  await policy(1);
  const row = await database.prisma.artworkUpload.findUniqueOrThrow({ where: { id: pending.uploadId } });
  let deletionId = "", latestPreview = "";

  await t.test("the full post-expiry recovery period and an active completion lease both prevent disposal", async () => {
    instant = new Date(row.expiresAt.getTime() + DAY - 1);
    let result = await preview(); assert.equal(result.eligibleRecordCount, 0); assert.match(result.candidates[0].reason, /recovery/u);
    instant = new Date(row.expiresAt.getTime() + DAY);
    await database.prisma.artworkUpload.update({ where: { id: pending.uploadId }, data: { status: "processing", operationId: randomUUID(), operationExpiresAt: new Date(instant.getTime() + 60_000) } });
    result = await preview(); assert.equal(result.eligibleFileCount, 0); assert.match(result.candidates[0].reason, /active.*lease/iu);
    instant = new Date(instant.getTime() + 60_001);
    result = await preview(); assert.equal(result.eligibleRecordCount, 1); assert.equal(result.eligibleFileCount, 1); latestPreview = result.id;
    assert.equal(store.calls.filter((call) => call.operation === "remove").length, 0);
  });
  await t.test("a changed policy invalidates its earlier confirmation before any storage call", async () => {
    await policy(2);
    await assert.rejects(retention.delete(owner, workspace.id, { previewId: latestPreview, confirmed: true, requestKey: randomUUID() }), (error: unknown) => error instanceof Error && "status" in error && error.status === 409);
    assert.equal(store.calls.filter((call) => call.operation === "remove").length, 0);
    await policy(1); latestPreview = (await preview()).id;
  });
  await t.test("another merchant's subject and saved preview cannot be used through direct requests", async () => {
    await retention.savePolicy(other, foreignWorkspace.id, { dataClass: "abandoned_artwork_uploads", days: 1, requestKey: randomUUID() });
    const foreignPreview = await retention.preview(other, foreignWorkspace.id, input());
    await assert.rejects(retention.hold(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", subjectId: foreign.uploadId, reason: "Wrong workspace fixture", requestKey: randomUUID() }));
    await assert.rejects(retention.delete(owner, workspace.id, { previewId: foreignPreview.id, confirmed: true, requestKey: randomUUID() }));
    await assert.rejects(retention.delete(other, workspace.id, { previewId: latestPreview, confirmed: true, requestKey: randomUUID() }));
    assert.ok(store.objects.has(pending.objectKey)); assert.ok(store.objects.has(foreign.objectKey));
  });
  await t.test("one confirmed deletion stays idempotent and later previews count retained metadata without inventing a protected file", async () => {
    const value = { previewId: latestPreview, confirmed: true, requestKey: randomUUID() };
    const result = await retention.delete(owner, workspace.id, value); deletionId = result.id;
    assert.equal(result.status, "completed"); assert.equal(result.items[0].status, "deleted");
    const repeats = await Promise.all([1, 2].map(() => retention.delete(owner, workspace.id, { ...value, requestKey: randomUUID() })));
    assert.ok(repeats.every((repeat) => repeat.id === deletionId));
    assert.equal(store.calls.filter((call) => call.operation === "remove" && call.key === pending.objectKey).length, 1);
    const after = await preview(); assert.equal(after.eligibleFileCount, 0); assert.equal(after.protectedRecordCount, 1); assert.equal(after.protectedFileCount, 0);
    await assert.rejects(retention.hold(owner, workspace.id, { dataClass: "abandoned_artwork_uploads", subjectId: pending.uploadId, reason: "A hold cannot restore removed bytes", requestKey: randomUUID() }));
    assert.ok(store.objects.has(foreign.objectKey));
  });
  await t.test("database guards retain immutable previews and terminal deletion outcomes", async () => {
    const original = await database.prisma.governanceRetentionItem.findFirstOrThrow({ where: { deletionId } });
    await assert.rejects(database.prisma.governanceRetentionPreview.delete({ where: { id: latestPreview } }));
    await assert.rejects(database.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true),set_config('peppypress.retention_workspace',${workspace.id},true),set_config('peppypress.retention_actor',${owner.id},true),set_config('peppypress.retention_now',${instant.toISOString()},true)`;
      await tx.governanceRetentionItem.update({ where: { id: original.id }, data: { status: "failed", reason: "Attempt to undo a retained successful result" } });
    }));
    assert.deepEqual(await database.prisma.governanceRetentionItem.findUniqueOrThrow({ where: { id: original.id } }), original);
  });
});
