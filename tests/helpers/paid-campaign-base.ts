import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createEtsyPublishingService } from "../../lib/etsy-publishing/service";
import { createEtsyPublishingWorker } from "../../lib/etsy-publishing/worker";
import { createContentCalendarService } from "../../lib/content-calendar/service";
import type { CalendarCampaignDetail, CalendarEntryDetail } from "../../lib/content-calendar/policy";
import { createPerformanceReviewFixture } from "./performance-review-fixtures";
import { etsyPublishingConnectionFixture, readyEtsyPublishingDraft } from "./etsy-publishing-fixtures";
import { listingProfileSaveFields } from "./listing-profile-fixtures";
import { etsyRawReceipt, etsyRawTransaction } from "./etsy-receipt-fixtures";
import { contentCalendarHttp, calendarRoute, campaignRoute, entryRoute } from "./content-calendar-http";
import { setFixtureContentCalendarService } from "./content-calendar-runtime";
import { socialCrop } from "./content-calendar-journey";
import { publicationFixtureSettings } from "./listing-publication-fixtures";
import { setFixturePaidCampaignApprovalClock } from "./paid-campaign-approval-runtime";

export const paidCampaignFixtureDates = { approval: "2026-12-03T12:00:00.000Z", start: "2026-12-03T12:15:00.000Z", end: "2026-12-10T23:59:59.000Z", firstPurchase: "2026-12-03T12:30:00.000Z", secondPurchase: "2026-12-03T12:45:00.000Z", outsidePurchase: "2026-12-03T14:00:00.000Z", touch: "2026-12-03T12:20:00.000Z", cutoff: "2026-12-03T15:30:00.000Z" } as const;
/** Genuine PP008 terms and PP038 records, plus a PP051 paid creative pinned to
 * a fixture-confirmed live listing for the very same purchased product/SKU. */
export async function createPaidCampaignFixtureBase(options: { baseURL?: string; migrateThrough?: string } = {}) {
  const base = await createPerformanceReviewFixture(options.baseURL, options);
  try {
    setFixturePaidCampaignApprovalClock(base.now);
    await base.database.prisma.workspace.update({ where: { id: base.workspaceId }, data: { name: "CosyHousePrints" } });
    const context = { database: base.database.prisma, actor: base.merchant, workspaceId: base.workspaceId, store: base.store, now: base.now }, prepared = await readyEtsyPublishingDraft(context, base.shop.id);
    let draft = await prepared.library.create(base.merchant, base.workspaceId, { title: "Kingfisher approved paid-pilot listing", productId: base.catalogue.kingfisher.product.id, shopId: base.shop.id, channel: "etsy", market: "GB", currency: "GBP", requestKey: randomUUID() }); const paidPack = await prepared.approvedPack(draft.listing.id, base.shop.id);
    draft = await prepared.library.save(base.merchant, base.workspaceId, draft.listing.id, listingProfileSaveFields(draft, { variants: [{ variantId: base.catalogue.a4.id, enabled: true, pricingVersionId: base.approvedPrice.id, priceOverrideMinor: null }], mediaPackVersionId: paidPack.versions[0].id, description: "Kingfisher botanical art print, A4 unframed, prepared for this exact approved paid pilot.", tags: ["Kingfisher print", "botanical wall art"] }));
    const review = await prepared.publication.saveSettings(base.merchant, base.workspaceId, draft.listing.id, { expectedVersion: 0, requestKey: randomUUID(), content: { ...publicationFixtureSettings, categoryAttributes: "[]" } }); assert.deepEqual(review.validation.blocking, []);
    const approved = await prepared.publication.signoff(base.merchant, base.workspaceId, draft.listing.id, { fingerprint: review.fingerprint, requestKey: randomUUID(), note: "Owner approves this exact Kingfisher product, A4 SKU, GBP40 price and gallery for the local paid-campaign fixture." }); assert.ok(approved.currentApproval);
    const publication = await etsyPublishingConnectionFixture({ database: base.database.prisma, actor: base.merchant, workspaceId: base.workspaceId, shopId: base.shop.id, baseURL: base.baseURL, now: base.now });
    const publisher = createEtsyPublishingService({ database: base.database.prisma, checkConnection: (...args) => publication.connection.assertPublishAllowed(...args), now: base.now });
    const queued = await publisher.enqueue(base.merchant, base.workspaceId, draft.listing.id, { signoffId: approved.currentApproval.id, fingerprint: approved.currentApproval.fingerprint, requestKey: randomUUID(), confirmed: true });
    await createEtsyPublishingWorker({ database: base.database.prisma, storage: base.store.storage, withSession: publication.withSession, now: base.now, retryDelayMs: 0 }).runOnce();
    const live = await publisher.get(base.merchant, base.workspaceId, queued.job.id); assert.equal(live.job.status, "published"); assert.equal(live.job.remoteState, "active"); draft = await prepared.library.get(base.merchant, base.workspaceId, draft.listing.id);
    // Restore the existing fixture receipt account after the separate listing
    // consent. It keeps its genuine encrypted-token/session wrapper and all
    // later imports read-only, while the confirmed listing record remains.
    const session = await base.database.prisma.session.findFirstOrThrow({ where: { userId: base.merchant.id }, orderBy: { createdAt: "desc" } }), started = await base.connection.connection.startReceiptConsent(base.merchant, base.workspaceId, base.shop.id, session.id), consent = base.connection.authorizeAttempt(started);
    const callback = await base.connection.connection.callback(base.merchant, session.id, consent); assert.equal(callback.outcome, "confirmation_required", "Receipt consent outcome: " + callback.messageCode); await base.connection.connection.confirm(base.merchant, base.workspaceId, base.shop.id, session.id, { attemptId: started.attemptId });
    const calendarService = createContentCalendarService({ database: base.database.prisma, storage: base.store.storage, now: base.now }); setFixtureContentCalendarService(calendarService);
    const calendarHttp = contentCalendarHttp(base.baseURL, base.workspaceId, base.merchant), campaign = await calendarHttp.json<CalendarCampaignDetail>(calendarRoute, "POST", { title: "Kingfisher paid pilot creative", goal: "Review the exact paid creative and live destination separately from its spending plan.", productIds: [base.catalogue.kingfisher.product.id], requestKey: randomUUID() }, base.operator, {}, 201);
    const pack = paidPack.versions[0], item = pack.manifest.items[0];
    let creative = await calendarHttp.json<CalendarEntryDetail>(campaignRoute + "/entries", "POST", { title: "Kingfisher paid Pinterest pilot", kind: "paid_advert", channel: "pinterest", account: "CosyHousePrints paid Pinterest account", accountOwner: "CosyHousePrints merchant", responsibleId: base.operator.id, localDate: "2026-12-03", localTime: "12:15", timeZone: "Europe/London", shopId: base.shop.id, listingId: draft.listing.id, copy: "Discover the Kingfisher botanical art print for a calm corner at home.", altText: "Kingfisher A4 print shown in its approved room scene.", creative: { packVersionId: pack.id, itemId: item.id, crop: socialCrop(item, "pin") }, offer: null, changeSummary: "Merchant review of this exact static paid creative and confirmed live Etsy destination.", requestKey: randomUUID() }, base.operator, { campaignId: campaign.campaign.id }, 201);
    creative = await calendarHttp.json<CalendarEntryDetail>(entryRoute + "/request-approval", "POST", { revision: creative.revision.number, fingerprint: creative.revision.fingerprint, approverId: base.merchant.id, dueDate: "2026-12-04", changeSummary: "Approve this exact ad creative and destination. Spending still needs the separate paid-plan decision.", requestKey: randomUUID() }, base.operator, { entryId: creative.entry.id }); assert.ok(creative.revision.approval);
    await calendarHttp.json("workspaces/[workspaceId]/approvals/[id]/decision", "POST", { titleVersion: creative.revision.approval.titleVersion, decision: "approved", reason: "Owner approves the exact image and wording; this is not permission to buy or launch an advert." }, base.merchant, { id: creative.revision.approval.id });
    creative = await calendarHttp.json<CalendarEntryDetail>(entryRoute + "/ready", "POST", { revision: creative.revision.number, fingerprint: creative.revision.fingerprint, requestKey: randomUUID() }, base.operator, { entryId: creative.entry.id }); assert.equal(creative.revision.isReady, true);
    const sourceCalls = publication.remote.calls.length; assert.ok(live.job.externalListingId); const remoteSource = publication.remote.records.get(live.job.externalListingId), variation = remoteSource?.inventory.products.find((product) => product.sku === base.catalogue.a4.sku); assert.ok(variation);
    function rawOrder(id: string, transactionId: string, purchaseAt: string) {
      const seconds = Math.floor(Date.parse(purchaseAt) / 1000), line = etsyRawTransaction({ id: transactionId, receiptId: id, listingId: live.job.externalListingId!, productId: variation!.productId, sku: base.catalogue.a4.sku, title: "Kingfisher A4 paid-pilot print", quantity: 1, priceMinor: 4000 }); line.created_timestamp = seconds; line.create_timestamp = seconds; line.paid_timestamp = seconds + 10; line.shipping_cost.amount = "0";
      const raw = etsyRawReceipt({ id, updated: seconds + 60, transactions: [line] }); raw.created_timestamp = seconds; raw.create_timestamp = seconds; for (const amount of [raw.total_price, raw.subtotal, raw.grandtotal]) amount.amount = "4000"; for (const amount of [raw.discount_amt, raw.total_shipping_cost, raw.total_tax_cost, raw.total_vat_cost, raw.gift_wrap_price]) amount.amount = "0"; return raw;
    }
    async function addOrder(id: string, transactionId: string, purchaseAt: string, costed = true) {
      base.setTime(new Date(Math.max(base.now().getTime(), Date.parse(purchaseAt) + 2 * 60_000))); const raw = rawOrder(id, transactionId, purchaseAt), order = await base.ingest(raw), occurredAt = new Date(Date.parse(purchaseAt) + 60_000).toISOString(), prefix = "PP055-" + id;
      await base.transactions.synchronize(base.merchant, base.workspaceId, { shopId: base.shop.id, orderId: order.order.id, requestKey: randomUUID() });
      async function costs() { if (costed) await base.actual(order.order.id, prefix + "-PRODUCTION", "supplier_production", 1400, { occurredAt }); await base.actual(order.order.id, prefix + "-POSTAGE", "supplier_postage", 0, { occurredAt }); await base.actual(order.order.id, prefix + "-FEE", "marketplace_fee", 400, { occurredAt }); }
      await costs(); return { order, raw, purchaseAt, costs, costed };
    }
    base.setTime(paidCampaignFixtureDates.approval);
    return { ...base, workspace: { ...base.workspace, name: "CosyHousePrints" }, owner: base.merchant, operator: base.operator, otherOperator: base.coordinator, context, publication, publisher, live, listing: draft, prepared: { ...prepared, draft, pack: paidPack, product: base.catalogue.kingfisher }, approved, calendarService, calendarHttp, calendarCampaign: campaign, creative, addOrder, dates: paidCampaignFixtureDates,
      assertNoPaidExternalWrites() { assert.equal(publication.remote.calls.length, sourceCalls); assert.equal(base.providerCalls(), 0); },
    };
  } catch (error) { await base.close(); throw error; }
}
export type PaidCampaignFixtureBase = Awaited<ReturnType<typeof createPaidCampaignFixtureBase>>;
