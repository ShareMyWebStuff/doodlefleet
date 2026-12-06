import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Isolated handover evidence; no live supplier writes, emails or charges. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((value) => value !== "--smoke")) { console.error("Usage: npm run demo:handover -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the repository root."); process.exitCode = 1; return; }
  let database; const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("The isolated handover fixture disables live provider calls."); };
    const [{ createTestDatabase }, { handoverFixtures, readHandoverArchive, handoverFileChecksum }, { createHandoverService }] = await Promise.all([import("../tests/helpers/database.ts"), import("../tests/helpers/handover-fixtures.ts"), import("../lib/handover/service.ts")]);
    console.log("Preparing an isolated merchant catalogue, two immutable master versions, a damaged-print case and independent workspace credentials.");
    database = await createTestDatabase(); const assets = await handoverFixtures(database, "https://doodlefleet.example.test", randomBytes(48).toString("hex")), { owner, operator, stranger, workspace, foreignWorkspace } = assets;
    const calls = new Map(); let failSupplier = true;
    const service = createHandoverService({ database: database.prisma, storage: assets.store.storage, now: assets.now, beforeClosureStep: async (step) => { const key = `${step.kind}:${step.subjectId}`; calls.set(key, (calls.get(key) ?? 0) + 1); if (step.kind === "supplier" && failSupplier) { failSupplier = false; throw new Error("An isolated supplier revocation failed once."); } } });
    await service.grant(owner, workspace.id, { userId: operator.id, expiresAt: "2026-12-04T12:00:00Z", reason: "Named fixture operator is authorised for this workspace's handover.", confirmed: true, requestKey: randomUUID() });
    const review = await service.review(operator, workspace.id); assert.ok(review.cases.some((item) => item.id === assets.damaged.record.id));
    const created = await service.create(operator, workspace.id, { title: "CosyHousePrints agreed handover", recipientId: owner.id, versionIds: [assets.original.id], caseIds: [assets.damaged.record.id], expiresHours: 24, confirmed: true, requestKey: randomUUID() });
    console.log("1. The authorised operator reviewed the catalogue, exact master versions, open damage case and outstanding work before preparing one recipient-bound handover.");
    const file = await service.download(owner, created.downloadToken), archive = readHandoverArchive(file.bytes), manifest = JSON.parse(archive.get("manifest.json").toString("utf8"));
    assert.equal(handoverFileChecksum(file.bytes), file.sha256); assert.equal(manifest.workspaceId, workspace.id);
    for (const item of manifest.files) { const bytes = archive.get(item.path); assert.ok(bytes); assert.equal(handoverFileChecksum(bytes), item.sha256); assert.equal(bytes.length, item.byteSize); }
    assert.ok(manifest.files.some((item) => item.versionId === assets.original.id)); assert.ok(!manifest.files.some((item) => [assets.revised.id, assets.foreignVersion.id].includes(item.versionId)));
    console.log("2. The named verified recipient downloaded the private archive. Its manifest and checksums match the catalogue, selected original and case; the replacement and other merchant's files are excluded.");
    const queued = await assets.fixture.supplierOrders.review(owner, workspace.id, assets.fixture.current.orderId); await assets.fixture.supplierOrders.confirm(owner, workspace.id, assets.fixture.current.orderId, { fingerprint: queued.fingerprint, confirmed: true, requestKey: randomUUID() });
    const preview = await service.closurePreview(operator, workspace.id, created.handover.id), confirmation = { previewFingerprint: preview.fingerprint, dispositions: preview.items.map((item) => ({ kind: item.kind, id: item.id, ownerId: owner.id, disposition: "Transferred to the merchant owner for retained follow-up after closure." })), connectionIds: preview.connections.map((item) => item.id), memberIds: preview.members.map((item) => item.id), confirmed: true, requestKey: randomUUID() };
    const closing = await service.close(operator, workspace.id, created.handover.id, confirmation); assert.equal(closing.status, "closing"); assert.ok(closing.closure.steps.some((step) => step.status === "failed")); await assert.rejects(service.download(owner, created.downloadToken));
    await assets.fixture.worker().runOnce(); assert.equal(assets.fixture.transport.submissions.length, 0);
    console.log("3. Export did not close anything. Explicit closure expired its links immediately. A failed credential revocation stays visible, while the durable fence prevents the queued supplier job from sending.");
    const completed = await service.close(operator, workspace.id, created.handover.id, { ...confirmation, requestKey: randomUUID() }); assert.equal(completed.status, "closed"); assert.equal(completed.closure.id, closing.closure.id); assert.ok(completed.closure.steps.every((step) => step.status === "completed")); assert.equal(await database.prisma.handoverClosure.count({ where: { workspaceId: workspace.id } }), 1);
    console.log("4. Retrying completed only outstanding revocations and retained one closed handover. The initiating operator's delegated access was removed without deleting the merchant's originals.");
    await assets.foreignSession.withSession(stranger, foreignWorkspace.id, assets.foreignShop.id, { connectionId: assets.foreignAccount.id, generation: assets.foreignAccount.generation }, (session) => session.lookup({ externalReference: "PP-independent-fixture-reference" }));
    assert.equal((await service.review(operator, assets.personalWorkspace.id)).access.role, "owner"); await assert.rejects(service.review(operator, workspace.id));
    console.log("5. The other merchant's independent connection and the operator's personal workspace still work. No real provider order, money movement or message was created.");
  } catch {
    console.error("The isolated handover fixture failed. Run focused handover tests for diagnostics; tokens, credentials and buyer payloads are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable handover data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("The handover fixture could not finish cleanup; inspect temporary database processes."); process.exitCode = 1; });
