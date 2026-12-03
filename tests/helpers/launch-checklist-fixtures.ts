import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createEtsyPublishingService } from "../../lib/etsy-publishing/service";
import { createEtsyPublishingWorker } from "../../lib/etsy-publishing/worker";
import type { ListingPublicationReview } from "../../lib/listing-publication/policy";
import { readyEtsyPublishingDraft, etsyPublishingConnectionFixture } from "./etsy-publishing-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

/** Actual PP028 owner approval, private gallery, consent and verified live identity. */
export async function readyLaunchChecklistCatalogue(context: SceneFixtureContext, shopId: string) {
  const retained = await readyEtsyPublishingDraft(context, shopId);
  const connection = await etsyPublishingConnectionFixture({ database: context.database, actor: context.actor, workspaceId: context.workspaceId, shopId, now: context.now ?? (() => new Date()) });
  const publisher = createEtsyPublishingService({ database: context.database, checkConnection: (actor, wid, id) => connection.connection.assertPublishAllowed(actor, wid, id), now: context.now });
  async function publish(approved: ListingPublicationReview) {
    assert.ok(approved.currentApproval);
    const queued = await publisher.enqueue(context.actor, context.workspaceId, approved.detail.listing.id, { signoffId: approved.currentApproval.id, fingerprint: approved.fingerprint, requestKey: randomUUID(), confirmed: true });
    await createEtsyPublishingWorker({ database: context.database, storage: context.store.storage, withSession: connection.withSession, now: context.now }).runOnce();
    const published = await publisher.get(context.actor, context.workspaceId, queued.job.id); assert.equal(published.job.status, "published", JSON.stringify(published.job)); assert.ok(published.job.externalListingId); assert.ok(published.job.verifiedAt);
    return { published, pilot: { listingId: published.job.listingId, externalListingId: published.job.externalListingId, listingUrl: published.job.externalListingUrl!, shopId, externalShopId: published.job.externalShopId } };
  }
  const initial = await publish(retained.approved);
  async function another(title: string) { const prepared = await retained.another(title); return { ...prepared, ...await publish(prepared.approved) }; }
  return { ...retained, ...initial, connection, publisher, another, prepare: retained.another, publishApproved: publish };
}

/** Non-sensitive, local-only references; they never place an order or query a carrier. */
export const launchChecklistFixtureEvidence = {
  inspectedAt: "2026-12-03T04:00:00.000Z",
  orderReference: "3128495701",
  orderEvidence: "Local fixture: owner checked the existing Etsy receipt and matched its purchased SKU to the named pilot listing.",
  carrier: "Royal Mail",
  trackingReference: "RM927584016GB",
  trackingUrl: "https://www.royalmail.com/track-your-item#/tracking-results/RM927584016GB",
  trackingEvidence: "Local fixture: owner observed this exact order and carrier reference progressing through the recorded tracking page.",
};
