import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { createCustomerCaseService } from "../lib/customer-cases/service";
import { createCustomerCaseEvidenceService, inspectCustomerCaseEvidence, CUSTOMER_CASE_EVIDENCE_LEASE_MS, CUSTOMER_CASE_EVIDENCE_RECOVERY_MS } from "../lib/customer-cases/evidence";
import { ArtworkStorageError, type ArtworkStorage } from "../lib/artwork/storage";
import { WorkspaceAccessError } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors } from "./helpers/listing-editor-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

const denied = (status: number) => (error: unknown) => error instanceof WorkspaceAccessError && error.status === status;
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
test("PP036 private case evidence survives retries and abandoned work without losing original bytes or current authority", { timeout: 180_000 }, async (t) => {
  const database = await createTestDatabase(), releases: (() => void)[] = [], pending: Promise<unknown>[] = [];
  t.after(async () => { for (const release of releases) release(); await Promise.allSettled(pending); await database.close(); });
  const actors = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(40).toString("hex")), { owner, operator, stranger, workspace, foreignWorkspace, shopA, foreignShop } = actors;
  let instant = new Date(); const now = () => new Date(instant), store = renderFixtureStorage(), cases = createCustomerCaseService({ database: database.prisma, now }), evidence = createCustomerCaseEvidenceService({ database: database.prisma, storage: store.storage, now });
  const granted = await cases.grant(owner, workspace.id, shopA.id, { userId: operator.id, expiresAt: new Date(instant.getTime() + 7 * 86_400_000).toISOString(), reason: "Local evidence lifecycle fixture authorises only this shop's private cases.", confirmed: true, requestKey: randomUUID() }), grant = granted.grants.find((item) => item.userId === operator.id && !item.revokedAt)!;
  const create = (shopId: string, title: string, assigneeId: string | null = owner.id) => ({ shopId, kind: "presale", title, enquiry: "Local merchant enquiry; no order or buyer message was sent.", assigneeId, responseDeadline: new Date(instant.getTime() + 3_600_000).toISOString(), nextAction: "Inspect the private case photo.", requestKey: randomUUID() });
  const first = await cases.create(owner, workspace.id, create(shopA.id, "Private pre-sale evidence", operator.id)), second = await cases.create(owner, workspace.id, create(shopA.id, "Separate private enquiry")), foreign = await cases.create(stranger, foreignWorkspace.id, create(foreignShop.id, "Other merchant enquiry", stranger.id)), caseId = first.record.id;
  const bytes = await sharp({ create: { width: 80, height: 50, channels: 4, background: { r: 34, g: 98, b: 123, alpha: 0.8 } } }).png().toBuffer(), input = () => ({ requestKey: randomUUID(), filename: "private-damage-photo.png", contentType: "image/png", bytes: Buffer.from(bytes) });
  let retainedId = "";

  await t.test("an accepted immutable write with a lost response recovers the same record and records one audit event", async () => {
    const attempt = input(); store.loseNextWriteResponse(); await assert.rejects(evidence.upload(owner, workspace.id, caseId, attempt), denied(503));
    const failed = await database.prisma.customerCaseEvidence.findUniqueOrThrow({ where: { workspaceId_requestKey: { workspaceId: workspace.id, requestKey: attempt.requestKey } } }); assert.equal(failed.status, "failed"); assert.ok(store.objects.has(failed.objectKey));
    const recovered = await evidence.upload(owner, workspace.id, caseId, attempt); retainedId = recovered.id; assert.equal(recovered.id, failed.id); assert.equal(recovered.status, "completed"); assert.equal(recovered.sha256, sha(bytes));
    assert.deepEqual(await evidence.upload(owner, workspace.id, caseId, attempt), recovered);
    const file = await evidence.download(owner, workspace.id, caseId, recovered.id); assert.deepEqual(file.bytes, bytes); assert.equal(file.sha256, sha(bytes)); assert.ok(!JSON.stringify(recovered).includes(failed.objectKey)); assert.ok(!JSON.stringify(recovered).includes("operationId"));
    assert.equal(await database.prisma.customerCaseEvent.count({ where: { caseId, event: "evidence_added", data: { path: ["evidenceId"], equals: recovered.id } } }), 1);
    await assert.rejects(evidence.upload(owner, workspace.id, second.record.id, attempt), denied(409));
    await assert.rejects(evidence.upload(operator, workspace.id, caseId, attempt), denied(409));
    await assert.rejects(evidence.upload(owner, workspace.id, caseId, { ...attempt, bytes: Buffer.from("a different private file") }), denied(409));
  });

  await t.test("an unfinished lease is exclusive, an expired lease can recover, and a late completion cannot replace the success", async () => {
    let entered!: () => void, release!: () => void; const started = new Promise<void>((resolve) => { entered = resolve; }), wait = new Promise<void>((resolve) => { release = resolve; }); releases.push(release); let inspections = 0;
    const guarded = createCustomerCaseEvidenceService({ database: database.prisma, storage: store.storage, now, inspect: async (value) => { if (++inspections === 1) { entered(); await wait; } return inspectCustomerCaseEvidence(value); } });
    const attempt = input(), callerBuffer = attempt.bytes, firstAttempt = guarded.upload(owner, workspace.id, caseId, attempt).catch((error) => error); pending.push(firstAttempt); await started;
    await assert.rejects(guarded.upload(owner, workspace.id, caseId, { ...attempt, bytes: Buffer.from(bytes) }), denied(409));
    callerBuffer.fill(0); instant = new Date(instant.getTime() + CUSTOMER_CASE_EVIDENCE_LEASE_MS + 1);
    const recovered = await guarded.upload(owner, workspace.id, caseId, { ...attempt, bytes: Buffer.from(bytes) }); assert.equal(recovered.status, "completed"); release(); const stale = await firstAttempt; assert.ok(stale instanceof WorkspaceAccessError); assert.equal(stale.status, 409);
    assert.deepEqual((await evidence.download(owner, workspace.id, caseId, recovered.id)).bytes, bytes); assert.equal(await database.prisma.customerCaseEvidence.count({ where: { workspaceId: workspace.id, requestKey: attempt.requestKey } }), 1);
    assert.equal(await database.prisma.customerCaseEvent.count({ where: { caseId, event: "evidence_added", data: { path: ["evidenceId"], equals: recovered.id } } }), 1);
  });

  await t.test("failed or invalid new evidence leaves earlier photographs available, and retry identity cannot change", async () => {
    let unavailable = true; const storage: ArtworkStorage = { ...store.storage, async writeImmutable(value) { if (unavailable) throw new ArtworkStorageError("unavailable"); return store.storage.writeImmutable(value); } }, service = createCustomerCaseEvidenceService({ database: database.prisma, storage, now }), attempt = input();
    await assert.rejects(service.upload(owner, workspace.id, caseId, attempt), denied(503)); assert.deepEqual((await evidence.download(owner, workspace.id, caseId, retainedId)).bytes, bytes); unavailable = false; const fixed = await service.upload(owner, workspace.id, caseId, attempt); assert.equal(fixed.status, "completed");
    const bad = { ...input(), bytes: Buffer.from("This is not a PNG even with a PNG filename.") }; await assert.rejects(evidence.upload(owner, workspace.id, caseId, bad), denied(400));
    const invalid = await database.prisma.customerCaseEvidence.findUniqueOrThrow({ where: { workspaceId_requestKey: { workspaceId: workspace.id, requestKey: bad.requestKey } } }); assert.equal(invalid.status, "failed"); assert.equal(store.objects.has(invalid.objectKey), false);
    instant = new Date(invalid.createdAt.getTime() + CUSTOMER_CASE_EVIDENCE_RECOVERY_MS + 1); await assert.rejects(evidence.upload(owner, workspace.id, caseId, bad), (error) => denied(409)(error) && /expired/u.test((error as Error).message));
    const original = await database.prisma.customerCaseEvidence.findUniqueOrThrow({ where: { id: retainedId } }), saved = Buffer.from(store.objects.get(original.objectKey)!); store.objects.set(original.objectKey, Buffer.from("corrupt private bytes")); await assert.rejects(evidence.download(owner, workspace.id, caseId, retainedId), denied(503)); store.objects.set(original.objectKey, saved);
  });

  await t.test("resolved cases reject uploads before bytes are consumed while historical downloads survive resolve and reopen", async () => {
    const current = await cases.detail(owner, workspace.id, caseId), resolved = await cases.resolve(owner, workspace.id, caseId, { revision: current.record.revision, reason: "The fixture merchant resolved this enquiry using its retained photo.", evidenceIds: [retainedId], requestKey: randomUUID() });
    assert.equal(resolved.record.status, "resolved"); await assert.rejects(evidence.authorizeUpload(owner, workspace.id, caseId), denied(409)); await assert.rejects(evidence.upload(owner, workspace.id, caseId, { ...input(), bytes: Buffer.from("invalid") }), denied(409));
    assert.deepEqual((await evidence.download(owner, workspace.id, caseId, retainedId)).bytes, bytes);
    await cases.reopen(owner, workspace.id, caseId, { revision: resolved.record.revision, assigneeId: operator.id, responseDeadline: new Date(instant.getTime() + 3_600_000).toISOString(), nextAction: "Inspect the follow-up photograph.", reason: "The local merchant supplied new context.", requestKey: randomUUID() }); await evidence.authorizeUpload(owner, workspace.id, caseId);
  });

  await t.test("case/workspace isolation and revocation are rechecked after private storage reads", async () => {
    await assert.rejects(evidence.download(owner, workspace.id, second.record.id, retainedId), denied(404)); await assert.rejects(evidence.download(stranger, workspace.id, caseId, retainedId), denied(403)); await assert.rejects(evidence.download(owner, foreignWorkspace.id, foreign.record.id, retainedId), denied(403));
    const row = await database.prisma.customerCaseEvidence.findUniqueOrThrow({ where: { id: retainedId } }), blocked = store.blockRead(row.objectKey); releases.push(blocked.release); const download = evidence.download(operator, workspace.id, caseId, retainedId).catch((error) => error); pending.push(download); await blocked.started;
    await cases.revoke(owner, workspace.id, shopA.id, { grantId: grant.id, reason: "The fixture revokes private case access while the download is already reading bytes.", requestKey: randomUUID() }); blocked.release(); const stopped = await download; assert.ok(stopped instanceof WorkspaceAccessError); assert.equal(stopped.status, 403);
    await assert.rejects(evidence.authorizeUpload(operator, workspace.id, caseId), denied(403)); assert.deepEqual((await evidence.download(owner, workspace.id, caseId, retainedId)).bytes, bytes);
  });
});
