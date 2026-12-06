import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApprovalRepository } from "../../lib/workspaces/approvals";
import { createShopRepository } from "../../lib/workspaces/shops";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import { createPricingService } from "../../lib/pricing/service";
import { createEtsyReceiptService } from "../../lib/etsy-receipts/service";
import { createEtsyReceiptWorker } from "../../lib/etsy-receipts/worker";
import { createTransactionService } from "../../lib/transactions/service";
import { readyEtsyReceiptCatalogue, etsyReceiptConnectionFixture, etsyRawReceipt, etsyRawTransaction, receiptFixtureIds } from "./etsy-receipt-fixtures";
import { createServiceInvoiceFixtureBase } from "./service-invoice-fixtures";
import { renderFixtureStorage } from "./render-storage";

export const PERFORMANCE_REVIEW_ORIGIN = "https://doodlefleet.example.test";
export const performanceFixtureDates = { pricing: "2026-12-02T10:00:00.000Z", purchase: "2026-12-03T08:00:00.000Z", charge: "2026-12-03T09:00:00.000Z", firstCutoff: "2026-12-03T11:00:00.000Z", secondSaleCutoff: "2026-12-03T11:01:00.000Z", laterCutoff: "2026-12-03T12:00:00.000Z" } as const;

/** Real PP008 agreement, PP023 approval, PP031 ingestion and PP038 entries.
 * Everything is disposable and every provider response/email stays local. */
export async function createPerformanceReviewFixture(baseURL = PERFORMANCE_REVIEW_ORIGIN, options: { migrateThrough?: string } = {}) {
  const base = await createServiceInvoiceFixtureBase(baseURL, options);
  try {
    const { database, merchant, coordinator, operator, stranger, main, foreign } = base;
    const workspaceId = main.workspaceId;
    const setTime = (value: string | Date) => { const at = new Date(value); assert.ok(Number.isFinite(at.getTime())); base.tick(at.getTime() - base.now().getTime()); };
    await database.prisma.workspaceMembership.create({ data: { workspaceId, userId: coordinator.id, role: "operator" } });
    const shops = createShopRepository(database.prisma), shop = await shops.create(merchant, workspaceId, { name: "CosyHousePrints monthly review" }), otherShop = await shops.create(merchant, workspaceId, { name: "CosyHousePrints separate shop" }), foreignShop = await shops.create(stranger, foreign.workspaceId, { name: "Another merchant monthly review" });
    const personalWorkspace = await resolvePersonalWorkspace(database.prisma, coordinator), personalShop = await shops.create(coordinator, personalWorkspace.id, { name: "Coordinator personal shop" });
    setTime(performanceFixtureDates.pricing);
    const store = renderFixtureStorage(), catalogue = await readyEtsyReceiptCatalogue({ database: database.prisma, actor: merchant, workspaceId, store, now: base.now }, shop.id);
    const pricing = createPricingService({ database: database.prisma, now: base.now });
    const price = await pricing.create(merchant, workspaceId, {
      variantId: catalogue.a4.id, market: "GB", costMode: "assumption", requestKey: randomUUID(), sourceReference: "PP056 exact approved fixture: GBP40 item, GBP12 supplier production, explicit zero supplier postage, GBP4 selling fee. No provider charge is inferred from approval.",
      inputs: { currency: "GBP", itemPriceMinor: 4000, discountMinor: 0, buyerDeliveryMinor: 0, productionCostMinor: 1200, shippingCostMinor: 0, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 400, otherCostMinor: 0, targetContributionMinor: 2400, minNetItemPriceMinor: 4000, maxDiscountBps: 0, feeBasis: "net_item" },
    });
    const review = await pricing.requestApproval(merchant, workspaceId, price.profile.id, { revision: 1, dueDate: "2026-12-06", changeSummary: "Approve the exact GBP24 contribution estimate for a GBP40 monthly-review print." });
    base.tick();
    await createApprovalRepository(database.prisma, { now: base.now }).decide(merchant, workspaceId, review.id, { titleVersion: review.titleVersion, pricingRevision: 1, decision: "approved", reason: "Merchant accepts this exact illustrative GBP12 supplier and GBP4 fee estimate; no real payment is made." });
    const approvedPrice = (await pricing.get(merchant, workspaceId, price.profile.id)).versions[0]; assert.ok(approvedPrice); assert.equal(approvedPrice.snapshot.calculation.contributionMinor, 2400);
    const timestamp = Math.floor(Date.parse(performanceFixtureDates.purchase) / 1000);
    function receipt(id: string, transactionId: string, seconds = 0) {
      const line = etsyRawTransaction({ id: transactionId, receiptId: id, listingId: receiptFixtureIds.kingfisherListing, productId: receiptFixtureIds.kingfisherA4, sku: catalogue.a4.sku, title: "Kingfisher A4 monthly-review print", quantity: 1, priceMinor: 4000 });
      line.created_timestamp = timestamp + seconds; line.create_timestamp = timestamp + seconds; line.paid_timestamp = timestamp + seconds + 10; line.shipping_cost.amount = "0";
      const raw = etsyRawReceipt({ id, updated: timestamp + seconds + 60, transactions: [line] }); raw.created_timestamp = timestamp + seconds; raw.create_timestamp = timestamp + seconds;
      raw.total_price.amount = "4000"; raw.subtotal.amount = "4000"; raw.discount_amt.amount = "0"; raw.total_shipping_cost.amount = "0"; raw.total_tax_cost.amount = "0"; raw.total_vat_cost.amount = "0"; raw.gift_wrap_price.amount = "0"; raw.grandtotal.amount = "4000";
      return raw;
    }
    setTime("2026-12-03T09:01:00.000Z");
    const original = receipt("38156001", "48156001"), laterSale = receipt("38156002", "48156002", 300);
    const connection = await etsyReceiptConnectionFixture({ database: database.prisma, actor: merchant, workspaceId, shopId: shop.id, now: base.now }, catalogue.connection, [original]);
    const receipts = createEtsyReceiptService({ database: database.prisma, now: base.now, scheduleEnabled: false, checkConnection: (...args) => connection.connection.assertReceiptReadAllowed(...args) });
    const worker = createEtsyReceiptWorker({ database: database.prisma, now: base.now, scheduleEnabled: false, maxAttempts: 1, retryDelayMs: 0, withSession: connection.withSession, checkConnection: (...args) => connection.connection.assertReceiptReadAllowed(...args) });
    async function ingest(raw = original) {
      const rows = connection.rows(), index = rows.findIndex((candidate) => candidate.receipt_id === raw.receipt_id); if (index < 0) rows.push(raw); else rows[index] = raw; connection.setRows(rows);
      const job = await receipts.refreshCurrentReceipt(merchant, workspaceId, shop.id, { receiptId: String(raw.receipt_id), requestKey: randomUUID() });
      for (let attempt = 0; attempt < 8; attempt++) { const current = await receipts.job(merchant, workspaceId, job.job.id); if (current.job.status === "completed") break; assert.ok(["queued", "running"].includes(current.job.status)); await worker.runOnce(); }
      assert.equal((await receipts.job(merchant, workspaceId, job.job.id)).job.status, "completed");
      const record = await database.prisma.etsyOrderReceipt.findUniqueOrThrow({ where: { workspaceId_externalShopId_receiptId: { workspaceId, externalShopId: catalogue.connection.externalShopId, receiptId: String(raw.receipt_id) } } });
      return receipts.get(merchant, workspaceId, record.orderId);
    }
    const first = await ingest();
    const transactions = createTransactionService({ database: database.prisma, now: base.now });
    setTime(performanceFixtureDates.firstCutoff);
    const granted = await transactions.grant(merchant, workspaceId, shop.id, { userId: coordinator.id, expiresAt: "2026-12-28T00:00:00.000Z", reason: "Merchant explicitly authorises the assigned service representative to prepare and share this shop's financial monthly review.", confirmed: true, requestKey: randomUUID() });
    const grant = granted.grants.find((candidate) => candidate.userId === coordinator.id && candidate.active); assert.ok(grant);
    async function actual(orderId: string | null, reference: string, category: string, amountMinor: number, extra: Record<string, unknown> = {}) {
      return transactions.record(merchant, workspaceId, { shopId: shop.id, ...(orderId ? { orderId } : {}), source: category === "marketplace_fee" ? "marketplace_statement" : "supplier_statement", reference, category, status: "confirmed", amountMinor, currency: "GBP", occurredAt: performanceFixtureDates.charge, description: "PP056 illustrative actual source observation; no money moved.", evidence: "Merchant checked the exact local source reference and charge date. All providers remain fixtures.", confirmed: true, requestKey: randomUUID(), ...extra });
    }
    await actual(first.order.id, "PP056-KINGFISHER-PRODUCTION-14", "supplier_production", 1400);
    await actual(first.order.id, "PP056-KINGFISHER-POSTAGE-ZERO", "supplier_postage", 0);
    await actual(first.order.id, "PP056-KINGFISHER-FEE-4", "marketplace_fee", 400);
    async function addUncostedSale() {
      setTime(performanceFixtureDates.secondSaleCutoff); const order = await ingest(laterSale);
      await actual(order.order.id, "PP056-SECOND-POSTAGE-ZERO", "supplier_postage", 0); await actual(order.order.id, "PP056-SECOND-FEE-4", "marketplace_fee", 400);
      return order;
    }
    return { ...base, workspaceId, shop, otherShop, foreignShop, personalWorkspace, personalShop, store, catalogue, pricing, approvedPrice, receipts, connection, first, original, laterSale, ingest, transactions, grant, actual, addUncostedSale, setTime, dates: performanceFixtureDates, identities: { owner: merchant, coordinator, ungrantedOperator: operator, intake: base.intake, stranger, admin: base.admin } };
  } catch (error) { await base.close(); throw error; }
}

export type PerformanceReviewFixture = Awaited<ReturnType<typeof createPerformanceReviewFixture>>;
