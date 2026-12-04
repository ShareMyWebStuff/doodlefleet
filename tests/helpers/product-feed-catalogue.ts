import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ContentCalendarFixture } from "./content-calendar-fixtures";
import { listingProfileSaveFields } from "./listing-profile-fixtures";
import { publicationFixtureSettings } from "./listing-publication-fixtures";
import { createEtsyPublishingService } from "../../lib/etsy-publishing/service";
import { createEtsyPublishingWorker } from "../../lib/etsy-publishing/worker";
import { createEtsySyncService } from "../../lib/etsy-sync/service";
import { etsySyncConnectionFixture } from "./etsy-sync-fixtures";

/** Separate real catalogue products, exact approved prices and PP026 listing
 * revisions. Public feed references are supplied later; private bytes stay here. */
export async function additionalProductFeedSource(fixture: ContentCalendarFixture, input: { name: string; sku: string }) {
  const retained = fixture.retained; assert.ok(retained);
  const { owner: actor, workspace: { id: workspaceId } } = fixture;
  let product = await retained.products.createProduct(actor, workspaceId, { name: input.name, type: "physical", artworkId: retained.product.product.sourceArtwork.id });
  product = await retained.products.addVariant(actor, workspaceId, product.product.id, { sku: input.sku, size: "A4", frame: "Unframed", finish: "Matt", status: "active" });
  const variant = product.variants[0];
  const profile = await retained.pricing.create(actor, workspaceId, { variantId: variant.id, market: "GB", requestKey: randomUUID(), costMode: "assumption", sourceReference: "PP053 illustrative fixture costs; no provider charge or fee claim.", inputs: {
    currency: "GBP", itemPriceMinor: 2400, discountMinor: 0, buyerDeliveryMinor: 0, productionCostMinor: 700, shippingCostMinor: 400,
    transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 100, otherCostMinor: 0,
    targetContributionMinor: 900, minNetItemPriceMinor: 1700, maxDiscountBps: 1000, feeBasis: "net_item",
  } });
  const priceRequest = await retained.pricing.requestApproval(actor, workspaceId, profile.profile.id, { revision: 1, dueDate: "2026-12-04", changeSummary: "Approve this exact product-feed fixture price." });
  await retained.approvals.decide(actor, workspaceId, priceRequest.id, { titleVersion: priceRequest.titleVersion, pricingRevision: priceRequest.pricing!.revision, decision: "approved", reason: "Owner accepts the illustrative GBP price used by this isolated feed fixture." });
  let draft = await retained.library.create(actor, workspaceId, { title: input.name, productId: product.product.id, shopId: fixture.shopA.id, channel: "etsy", market: "GB", currency: "GBP", requestKey: randomUUID() });
  const pack = await retained.approvedPack(draft.listing.id, fixture.shopA.id);
  draft = await retained.library.save(actor, workspaceId, draft.listing.id, listingProfileSaveFields(draft, { description: input.name + " original botanical artwork, printed to order.", tags: ["botanical print", "wall art"], mediaPackVersionId: pack.versions[0].id }));
  const review = await retained.publication.saveSettings(actor, workspaceId, draft.listing.id, { expectedVersion: 0, requestKey: randomUUID(), content: { ...publicationFixtureSettings, categoryAttributes: "[]" } });
  assert.deepEqual(review.validation.blocking, []);
  const approved = await retained.publication.signoff(actor, workspaceId, draft.listing.id, { fingerprint: review.fingerprint, requestKey: randomUUID(), note: "Owner accepts this exact product-feed fixture listing revision." });
  assert.ok(approved.currentApproval);
  return { product, variant, draft, pack, approved };
}

/** Exercise the real PP029 local-stock path after a fixture-only Etsy publish.
 * No change is sent to Etsy; the local zero is the feed's availability source. */
export async function setProductFeedSourceStock(fixture: ContentCalendarFixture, source: Awaited<ReturnType<typeof additionalProductFeedSource>>, quantity: number) {
  assert.ok(fixture.publicationFixture); assert.ok(source.approved.currentApproval);
  const connection = fixture.publicationFixture;
  let link = await fixture.database.prisma.etsyExternalListing.findFirst({ where: { workspaceId: fixture.workspace.id, listingId: source.draft.listing.id } });
  if (!link) {
    const publisher = createEtsyPublishingService({ database: fixture.database.prisma, checkConnection: (actor, wid, shopId) => connection.connection.assertPublishAllowed(actor, wid, shopId), now: fixture.now });
    const approval = source.approved.currentApproval;
    const queued = await publisher.enqueue(fixture.owner, fixture.workspace.id, source.draft.listing.id, { signoffId: approval.id, fingerprint: approval.fingerprint, requestKey: randomUUID(), confirmed: true });
    await createEtsyPublishingWorker({ database: fixture.database.prisma, storage: fixture.store.storage, withSession: connection.withSession, now: fixture.now, retryDelayMs: 0 }).runOnce();
    assert.equal((await publisher.get(fixture.owner, fixture.workspace.id, queued.job.id)).job.status, "published");
    link = await fixture.database.prisma.etsyExternalListing.findFirstOrThrow({ where: { workspaceId: fixture.workspace.id, listingId: source.draft.listing.id } });
  }
  const sync = etsySyncConnectionFixture(fixture.context, connection), service = createEtsySyncService({ database: fixture.database.prisma, withSession: sync.withSession, now: fixture.now });
  const checked = await service.check(fixture.owner, fixture.workspace.id, source.draft.listing.id, { requestKey: randomUUID() }), field = checked.review?.fields.find((entry) => entry.field === "stock" && entry.sku === source.variant.sku);
  assert.ok(checked.review); assert.ok(field);
  await service.saveLocal(fixture.owner, fixture.workspace.id, source.draft.listing.id, { reviewId: checked.review.id, fingerprint: checked.review.fingerprint, fieldKey: field.fieldKey, value: quantity, requestKey: randomUUID() });
  return link;
}
