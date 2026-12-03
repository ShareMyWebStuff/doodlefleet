import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createArtworkService } from "../../lib/artwork/service";
import { createRenderJobService } from "../../lib/render-jobs/service";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import { createEtsySyncService } from "../../lib/etsy-sync/service";
import { createEtsySyncWorker } from "../../lib/etsy-sync/worker";
import { createDraftRepository } from "../../lib/workspaces/drafts";
import { createApprovalRepository } from "../../lib/workspaces/approvals";
import { supplierConnectionActors } from "./supplier-connection-fixtures";
import { readyOrderReadinessCatalogue } from "./order-readiness-fixtures";
import { readyEtsySyncCatalogue, etsySyncConnectionFixture } from "./etsy-sync-fixtures";
import { renderFixtureStorage } from "./render-storage";
import type { TestDatabase } from "./database";

/** Every source below is produced by its existing workflow, not an alert fixture
 * insert. All provider bytes, original files and notification sends stay local. */
export async function operationalAlertFixtures(database: TestDatabase, baseURL: string, secret: string) {
  const actors = await supplierConnectionActors(database, baseURL, secret);
  const { owner, operator, reviewer, workspace, shopA } = actors;
  const store = renderFixtureStorage(); let clock = new Date("2026-12-03T12:00:00Z");
  const now = () => new Date(clock), advance = (milliseconds = 1000) => { clock = new Date(clock.getTime() + milliseconds); };
  const context = { database: database.prisma, actor: owner, workspaceId: workspace.id, store, now };
  const readiness = await readyOrderReadinessCatalogue(context, shopA.id);

  // Existing receipt data deliberately contains private buyer sentinels. An
  // operational message must never include any of those data or artwork names.
  const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now });
  const bytes = await sharp({ create: { width: 72, height: 90, channels: 4, background: { r: 54, g: 112, b: 64, alpha: 0.5 } } }).png().toBuffer();
  const upload = await artwork.beginUpload(operator, workspace.id, { requestKey: randomUUID(), title: "PRIVATE_BUYER_NAME unlogged artwork", filename: "PRIVATE_BUYER_NAME.png", contentType: "image/png", byteSize: bytes.length });
  store.upload(upload.upload.url, bytes);
  const version = await artwork.completeUpload(operator, workspace.id, upload.artworkId, { uploadId: upload.uploadId });
  const retainedVersion = await database.prisma.artworkVersion.findUniqueOrThrow({ where: { id: version.id } });
  const renders = createRenderJobService({ database: database.prisma, storage: store.storage, now });
  const renderWorker = () => createRenderWorker({ database: database.prisma, storage: store.storage, now, maxAttempts: 1, retryDelayMs: 0 });
  async function failRender(maxEdge = 512) {
    advance(); const queued = await renders.queue(operator, workspace.id, { requestKey: randomUUID(), versionIds: [version.id], settings: { maxEdge } });
    store.failReads.add(retainedVersion.objectKey); const result = await renderWorker().runOnce(); assert.equal(result.failed, 1);
    const job = await renders.get(operator, workspace.id, queued.job.id); assert.equal(job.items[0].status, "failed"); return job;
  }
  async function recoverRender(job: Awaited<ReturnType<typeof failRender>>) {
    advance(); store.failReads.delete(retainedVersion.objectKey);
    const queued = await renders.retry(operator, workspace.id, job.job.id, job.items[0].id);
    assert.equal(queued.items[0].status, "queued"); return queued;
  }

  const published = await readyEtsySyncCatalogue(context, shopA.id);
  const syncConnection = etsySyncConnectionFixture(context, published.connection);
  const sync = createEtsySyncService({ database: database.prisma, now, withSession: syncConnection.withSession, checkConnection: (actor, wid, shopId) => syncConnection.connection.assertSyncAllowed(actor, wid, shopId) });
  const syncWorker = () => createEtsySyncWorker({ database: database.prisma, now, withSession: syncConnection.withSession, maxAttempts: 1, retryDelayMs: 0 });
  async function unknownSync() {
    advance(); const listingId = published.draft.listing.id;
    await sync.prepare(owner, workspace.id, listingId, { requestKey: randomUUID() });
    let current = await sync.check(owner, workspace.id, listingId, { requestKey: randomUUID() }); assert.ok(current.review);
    const price = current.review.fields.find((field) => field.field === "price"); assert.ok(price?.sku);
    await sync.saveLocal(owner, workspace.id, listingId, { reviewId: current.review.id, fingerprint: current.review.fingerprint, fieldKey: price.fieldKey, value: { minor: 2500, currency: "GBP" }, requestKey: randomUUID() });
    const review = await published.publication.get(owner, workspace.id, listingId); assert.deepEqual(review.validation.blocking, []);
    await published.publication.signoff(owner, workspace.id, listingId, { fingerprint: review.fingerprint, requestKey: randomUUID(), note: "Owner approves this exact local price for a fixture-only uncertain Etsy write." });
    current = await sync.check(owner, workspace.id, listingId, { requestKey: randomUUID() }); assert.ok(current.review);
    const queued = await sync.apply(owner, workspace.id, listingId, { reviewId: current.review.id, fingerprint: current.review.fingerprint, decisions: [{ fieldKey: price.fieldKey, choice: "keep_local" }], confirmed: true, requestKey: randomUUID() });
    syncConnection.remote.fail(price.sku, "priceMinor", { afterApply: true });
    await syncWorker().runOnce(); const failed = await sync.job(owner, workspace.id, queued.job.id);
    assert.ok(failed.job.items.some((item) => item.errorKind === "outcome_unknown" || item.status === "outcome_unknown"), JSON.stringify(failed.job));
    return failed;
  }
  async function recoverSync(jobId: string) {
    advance(); await sync.retry(owner, workspace.id, jobId, { requestKey: randomUUID() }); await syncWorker().runOnce();
    const recovered = await sync.job(owner, workspace.id, jobId); assert.equal(recovered.job.status, "completed"); return recovered;
  }

  const drafts = createDraftRepository(database.prisma), approvals = createApprovalRepository(database.prisma, { now });
  const draft = await drafts.create(owner, workspace.id, { title: "PRIVATE_BUYER_NAME approval wording" });
  const overdueApproval = await approvals.request(owner, workspace.id, draft.id, { titleVersion: 1, approverId: reviewer.id, dueDate: "2026-12-02", changeSummary: "Named reviewer reviews this exact title. Notification must use safe identifiers only." });
  return { ...actors, store, now, advance, context, artwork, version, retainedVersion, renders, renderWorker, failRender, recoverRender, readiness, published, syncConnection, sync, syncWorker, unknownSync, recoverSync, overdueApproval, approvals };
}
