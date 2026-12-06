import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Disposable real-database workflow; all provider operations are local fixtures. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:etsy-publishing -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database; const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live network calls are disabled in the publishing fixture."); };
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, { readyEtsyPublishingDraft, etsyPublishingConnectionFixture }, { createEtsyPublishingService }, { createEtsyPublishingWorker }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"), import("../tests/helpers/etsy-publishing-fixtures.ts"), import("../lib/etsy-publishing/service.ts"), import("../lib/etsy-publishing/worker.ts"),
    ]);
    console.log("Preparing disposable publishing fixtures. Live Etsy, R2 and supplier requests are disabled; no fee can be incurred.");
    database = await createTestDatabase();
    const baseURL = "https://doodlefleet.example.test", actors = await listingEditorActors(database, baseURL, randomBytes(36).toString("base64url"));
    const { owner, stranger, workspace, shopA } = actors; const store = renderFixtureStorage(); let instant = new Date(); const now = () => new Date(instant);
    const prepared = await readyEtsyPublishingDraft({ database: database.prisma, actor: owner, workspaceId: workspace.id, store, now }, shopA.id);
    const fixture = await etsyPublishingConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, now, baseURL });
    const service = createEtsyPublishingService({ database: database.prisma, now, checkConnection: fixture.connection.assertPublishAllowed });
    const worker = () => createEtsyPublishingWorker({ database: database.prisma, storage: store.storage, withSession: fixture.withSession, now });
    async function enqueue(listingId) {
      const review = await service.review(owner, workspace.id, listingId); assert.equal(review.canPublish, true); assert.ok(review.review.currentApproval);
      const input = { signoffId: review.review.currentApproval.id, fingerprint: review.review.fingerprint, requestKey: randomUUID(), confirmed: true };
      const [first, duplicate] = await Promise.all([service.enqueue(owner, workspace.id, listingId, input), service.enqueue(owner, workspace.id, listingId, input)]); assert.equal(first.job.id, duplicate.job.id);
      return first.job.id;
    }
    const first = await enqueue(prepared.draft.listing.id); assert.equal(fixture.remote.count("createDraft"), 0, "Review and enqueue do not publish inside the web request.");
    await worker().runOnce(); const success = (await service.get(owner, workspace.id, first)).job;
    assert.equal(success.status, "published"); assert.equal(success.remoteState, "active"); assert.ok(success.externalListingId && success.externalListingUrl && success.verifiedAt); assert.equal(fixture.remote.count("createDraft"), 1);
    console.log("1. Double-click confirmation recovered one job. Kingfisher is fixture-confirmed live with an Etsy ID, URL and sync time after refresh.");

    const replacement = await prepared.another("Kingfisher restart recovery"), second = await enqueue(replacement.draft.listing.id);
    fixture.remote.fail("uploadImage", { kind: "validation" }); await worker().runOnce(); const interrupted = (await service.get(owner, workspace.id, second)).job;
    assert.ok(interrupted.externalListingId); assert.notEqual(interrupted.status, "published"); const created = fixture.remote.count("createDraft");
    await service.retry(owner, workspace.id, second, { requestKey: randomUUID() }); await worker().runOnce(); const resumed = (await service.get(owner, workspace.id, second)).job;
    assert.equal(resumed.status, "published"); assert.equal(resumed.externalListingId, interrupted.externalListingId); assert.equal(fixture.remote.count("createDraft"), created);
    console.log("2. A fresh worker resumed after a saved remote draft and media failure. It reused the saved Etsy ID; no second create occurred.");

    const lost = await prepared.another("Kingfisher accepted create, lost response"), third = await enqueue(lost.draft.listing.id);
    fixture.remote.fail("createDraft", { kind: "outcome_unknown", afterApply: true }); await worker().runOnce();
    let uncertain = (await service.get(owner, workspace.id, third)).job;
    if (!uncertain.reconciliation) { await service.retry(owner, workspace.id, third, { requestKey: randomUUID() }); await worker().runOnce(); uncertain = (await service.get(owner, workspace.id, third)).job; }
    assert.equal(uncertain.status, "needs_attention"); assert.ok(uncertain.uniqueExactCandidateId); const lostCreates = fixture.remote.count("createDraft");
    await service.retry(owner, workspace.id, third, { requestKey: randomUUID(), reconcileListingId: uncertain.uniqueExactCandidateId }); await worker().runOnce();
    const recovered = (await service.get(owner, workspace.id, third)).job; assert.equal(recovered.status, "published"); assert.equal(recovered.externalListingId, uncertain.uniqueExactCandidateId); assert.equal(fixture.remote.count("createDraft"), lostCreates);
    console.log("3. Etsy accepted a fixture create whose response was lost. Read-only reconciliation found one exact candidate; explicit owner confirmation resumed that draft without another create.");

    instant = new Date(instant.getTime() + 5000);
    const ambiguous = await prepared.another("Kingfisher ambiguous remote outcome"), fourth = await enqueue(ambiguous.draft.listing.id);
    fixture.remote.fail("createDraft", { kind: "outcome_unknown", afterApply: true }); await worker().runOnce();
    const remoteId = [...fixture.remote.records.values()].find((record) => record.listing.title === "Kingfisher ambiguous remote outcome")?.listing.listingId; assert.ok(remoteId); fixture.remote.duplicate(remoteId);
    await service.retry(owner, workspace.id, fourth, { requestKey: randomUUID() }); await worker().runOnce(); const held = (await service.get(owner, workspace.id, fourth)).job;
    assert.equal(held.status, "needs_attention"); assert.equal(held.uniqueExactCandidateId, null); assert.equal(held.reconciliation.candidates.length, 2); assert.equal(fixture.remote.count("createDraft"), lostCreates + 1);
    await assert.rejects(() => service.get(stranger, workspace.id, first), (error) => error.status === 403);
    console.log("4. Two remote candidates left the job on hold for checking. Retrying never created another listing; another workspace cannot read the job.");
    console.log("Publishing fixture passed. No live listing was published and no money moved.");
  } catch {
    console.error("The disposable publishing fixture failed. Run the focused etsy-publishing tests for diagnostics; credentials and private provider bodies are never printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable publishing data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Publishing fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
