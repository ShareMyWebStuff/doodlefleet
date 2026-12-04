import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createCatalogueImpactService } from "../../lib/catalogue-impact/service";
import type { CatalogueImpactDetail, ImpactInput } from "../../lib/catalogue-impact/policy";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import { createCatalogueImpactFixture, impactFileHash } from "./catalogue-impact-fixtures";
import { catalogueImpactHttp, catalogueImpactRoute } from "./catalogue-impact-http";
import { setFixtureCatalogueImpactService } from "./catalogue-impact-runtime";

export async function catalogueImpactJourneyFixture(baseURL?: string) {
  const fixture = await createCatalogueImpactFixture(baseURL), service = createCatalogueImpactService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
  setFixtureCatalogueImpactService(service);
  const http = catalogueImpactHttp(fixture.owner, fixture.workspace.id, fixture.baseURL);
  async function preview(input: ImpactInput) { return http.call<CatalogueImpactDetail>(catalogueImpactRoute, "POST", { ...input, requestKey: randomUUID() }); }
  async function confirm(detail: CatalogueImpactDetail, requestKey = randomUUID()) { return http.call<CatalogueImpactDetail>(catalogueImpactRoute + "/[previewId]/confirm", "POST", { fingerprint: detail.preview.fingerprint, requestKey, confirmed: true }, fixture.owner, { previewId: detail.preview.id }); }
  async function get(id: string) { return http.call<CatalogueImpactDetail>(catalogueImpactRoute + "/[previewId]", "GET", undefined, fixture.owner, { previewId: id }); }
  async function cancel(detail: CatalogueImpactDetail) { return http.call<CatalogueImpactDetail>(catalogueImpactRoute + "/[previewId]/cancel", "POST", { requestKey: randomUUID() }, fixture.owner, { previewId: detail.preview.id }); }
  return { ...fixture, service, http, preview, confirm, get, cancel };
}
export type CatalogueImpactJourney = Awaited<ReturnType<typeof catalogueImpactJourneyFixture>>;

/** Normal authenticated preview/confirm handlers and the existing render worker. */
export async function executeCatalogueImpactJourney(fixture: CatalogueImpactJourney) {
  const beforeWrites = fixture.connection.remote.calls.length, originalRevision = fixture.scene.images[0].current;
  const preview = await fixture.preview({ sourceKind: "template_version", sourceId: fixture.original.version.id, operation: "replace", replacementId: fixture.replacement.version.id });
  const listingIds = new Set(preview.preview.references.flatMap((reference) => reference.listingId ? [reference.listingId] : []));
  for (const current of [fixture.first, fixture.second, fixture.live]) assert.ok(listingIds.has(current.draft.listing.id), "Every exact dependent listing appears in the impact.");
  assert.ok(!listingIds.has(fixture.unrelated.draft.listing.id));
  assert.equal(preview.preview.references.filter((reference) => reference.kind === "active_listing").length, 1);
  assert.ok(preview.preview.work.sceneRevisionIds.includes(originalRevision.id));
  const originalMedia = await fixture.catalogue.library.get(fixture.owner, fixture.workspace.id, fixture.live.draft.listing.id), beforeJobs = await fixture.database.prisma.renderJob.count({ where: { workspaceId: fixture.workspace.id } });
  const originalHero = fixture.live.pack.versions[0].manifest.items.find((item) => item.kind === "scene")!;
  const originalFile = await fixture.catalogue.packs.download(fixture.owner, fixture.workspace.id, fixture.live.pack.pack.id, { version: 1, itemId: originalHero.id });

  const key = randomUUID(), [first, second] = await Promise.all([fixture.confirm(preview, key), fixture.confirm(preview, key)]);
  assert.equal(first.preview.id, second.preview.id); assert.ok(first.preview.confirmedAt);
  const queued = first.preview.effects.filter((effect) => effect.jobId); assert.equal(queued.length, preview.preview.work.sceneRevisionIds.length);
  assert.equal(new Set(queued.map((effect) => effect.jobId)).size, queued.length);
  assert.equal(await fixture.database.prisma.renderJob.count({ where: { workspaceId: fixture.workspace.id } }), beforeJobs + queued.length);
  assert.equal(fixture.connection.remote.calls.length, beforeWrites);
  const live = await fixture.catalogue.library.get(fixture.owner, fixture.workspace.id, fixture.live.draft.listing.id); assert.equal(live.editor.mediaPackVersionId, originalMedia.editor.mediaPackVersionId);
  for (let pass = 0; pass < queued.length + 2; pass++) { const worked = await createRenderWorker({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now }).runOnce(); if (!worked.claimed) break; }
  const updated = await fixture.scenes.get(fixture.owner, fixture.workspace.id, fixture.scene.batch.id), image = updated.images[0];
  assert.ok(image.current.number > originalRevision.number); assert.equal(image.current.status, "completed"); assert.equal(image.current.decision, null); assert.equal(image.current.template.id, fixture.replacement.version.id);
  assert.ok(image.history.some((revision) => revision.id === originalRevision.id && revision.decision?.decision === "approved"));
  const regeneratedFile = await fixture.scenes.download(fixture.owner, fixture.workspace.id, updated.batch.id, image.id, image.current.number); assert.equal(impactFileHash(regeneratedFile.bytes), image.current.result?.sha256);
  const preservedFile = await fixture.catalogue.packs.download(fixture.owner, fixture.workspace.id, fixture.live.pack.pack.id, { version: 1, itemId: originalHero.id }); assert.deepEqual(preservedFile.bytes, originalFile.bytes);

  const retainedLive = await fixture.catalogue.library.get(fixture.owner, fixture.workspace.id, fixture.live.draft.listing.id); assert.equal(retainedLive.editor.mediaPackVersionId, originalMedia.editor.mediaPackVersionId);
  assert.equal(fixture.networkRequests(), 0);
  return { preview, confirmed: first, updated, report: { provider: "fixture", affectedDrafts: 2, affectedLiveListings: 1, unrelatedListingExcluded: true, originalOutputVersions: preview.preview.work.sceneRevisionIds.length, regenerationJobs: queued.length, repeatedConfirmationExtraJobs: 0, regeneratedAwaitingReview: 1, liveMediaPreserved: true, liveMediaChecksum: impactFileHash(preservedFile.bytes), regeneratedFileChecksum: impactFileHash(regeneratedFile.bytes), etsyWritesDuringImpact: fixture.connection.remote.calls.length - beforeWrites, liveNetworkRequests: fixture.networkRequests() } };
}
