import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApprovalRepository } from "../../lib/workspaces/approvals";
import { createPricingService } from "../../lib/pricing/service";
import { createEtsyReceiptService } from "../../lib/etsy-receipts/service";
import { createEtsyReceiptWorker } from "../../lib/etsy-receipts/worker";
import { createOrderRefundService } from "../../lib/order-refunds/service";
import { createCustomerCaseService } from "../../lib/customer-cases/service";
import { createCustomerCaseEvidenceService } from "../../lib/customer-cases/evidence";
import { customerDamagePhoto } from "./customer-case-fixtures";
import { etsyRawReceipt, etsyRawTransaction, etsyReceiptConnectionFixture, readyEtsyReceiptCatalogue, receiptFixtureIds } from "./etsy-receipt-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

export const transactionFixtureDates = {
  pricing: "2026-12-02T10:00:00.000Z",
  sale: "2026-12-03T08:00:00.000Z",
  charges: "2026-12-03T09:00:00.000Z",
  refund: "2026-12-04T10:00:00.000Z",
  reprint: "2026-12-05T11:00:00.000Z",
} as const;
export type TransactionFixtureDates = { [K in keyof typeof transactionFixtureDates]: string };

/** Genuine private artwork/catalogue links, a PP023 approved cost estimate and
 * PP031 receipt. Every provider response and email remains a local fixture. */
export async function readyTransactionSources(context: SceneFixtureContext, shopId: string, dates: TransactionFixtureDates = transactionFixtureDates, prepareReceipt?: (receipt: ReturnType<typeof etsyRawReceipt>) => void) {
  const { database, actor, workspaceId } = context;
  let instant = new Date(dates.pricing);
  const now = () => new Date(instant);
  const setTime = (value: string | Date) => { instant = new Date(value); assert.ok(Number.isFinite(instant.getTime())); };
  const catalogue = await readyEtsyReceiptCatalogue({ ...context, now }, shopId), pricing = createPricingService({ database, now });
  const profile = await pricing.create(actor, workspaceId, {
    variantId: catalogue.a4.id, market: "GB", costMode: "assumption", sourceReference: "PP038 illustrative purchase-time estimate: two copies at GBP5.50 production each. The retained PP023 postage assumption is GBP4 per copy; its forecast remains distinct from the later single GBP4 actual order postage charge. Fees are assumptions rather than provider charges.", requestKey: randomUUID(),
    inputs: { currency: "GBP", itemPriceMinor: 2000, discountMinor: 200, buyerDeliveryMinor: 300, productionCostMinor: 550, shippingCostMinor: 400, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 100, otherCostMinor: 0, targetContributionMinor: 900, minNetItemPriceMinor: 1800, maxDiscountBps: 1000, feeBasis: "net_item" },
  });
  const priceRequest = await pricing.requestApproval(actor, workspaceId, profile.profile.id, { revision: 1, dueDate: "2026-12-06", changeSummary: "Exact illustrative catalogue estimate used for the PP038 purchase-time comparison." });
  setTime(new Date(instant.getTime() + 1000));
  await createApprovalRepository(database, { now }).decide(actor, workspaceId, priceRequest.id, { titleVersion: priceRequest.titleVersion, pricingRevision: 1, decision: "approved", reason: "Owner accepts this exact fixture estimate; no supplier charge is thereby confirmed." });
  const approvedPrice = (await pricing.get(actor, workspaceId, profile.profile.id)).versions[0]; assert.ok(approvedPrice);
  setTime(new Date(Date.parse(dates.charges) + 60_000));
  const purchaseTimestamp = Math.floor(Date.parse(dates.sale) / 1000), updated = purchaseTimestamp + 60, receiptId = "38138001", transactionId = "48138001";
  const transaction = etsyRawTransaction({ id: transactionId, receiptId, listingId: receiptFixtureIds.kingfisherListing, productId: receiptFixtureIds.kingfisherA4, sku: catalogue.a4.sku, title: "Kingfisher A4 unframed print", quantity: 2, priceMinor: 2000 });
  transaction.created_timestamp = purchaseTimestamp; transaction.create_timestamp = purchaseTimestamp; transaction.paid_timestamp = purchaseTimestamp + 10; transaction.shipping_cost.amount = "300";
  const raw = etsyRawReceipt({ id: receiptId, updated, transactions: [transaction] });
  raw.created_timestamp = purchaseTimestamp; raw.create_timestamp = purchaseTimestamp;
  raw.total_price.amount = "4000"; raw.subtotal.amount = "3600"; raw.discount_amt.amount = "400"; raw.total_shipping_cost.amount = "300"; raw.total_tax_cost.amount = "0"; raw.total_vat_cost.amount = "0"; raw.gift_wrap_price.amount = "0"; raw.grandtotal.amount = "3900";
  prepareReceipt?.(raw);
  const connection = await etsyReceiptConnectionFixture({ database, actor, workspaceId, shopId, now }, catalogue.connection, [raw]);
  const receipts = createEtsyReceiptService({ database, now, scheduleEnabled: false, checkConnection: (...args) => connection.connection.assertReceiptReadAllowed(...args) });
  const receiptWorker = createEtsyReceiptWorker({ database, now, scheduleEnabled: false, maxAttempts: 1, retryDelayMs: 0, withSession: connection.withSession, checkConnection: (...args) => connection.connection.assertReceiptReadAllowed(...args) });
  async function ingest(value = raw) {
    const rows = connection.rows(), index = rows.findIndex((item) => item.receipt_id === value.receipt_id); if (index < 0) rows.push(value); else rows[index] = value; connection.setRows(rows);
    const job = await receipts.refreshCurrentReceipt(actor, workspaceId, shopId, { receiptId: String(value.receipt_id), requestKey: randomUUID() });
    for (let attempt = 0; attempt < 8; attempt++) { const result = await receipts.job(actor, workspaceId, job.job.id); if (result.job.status === "completed") break; assert.ok(["queued", "running"].includes(result.job.status), JSON.stringify(result.job)); await receiptWorker.runOnce(); }
    assert.equal((await receipts.job(actor, workspaceId, job.job.id)).job.status, "completed");
    const record = await database.etsyOrderReceipt.findUniqueOrThrow({ where: { workspaceId_externalShopId_receiptId: { workspaceId, externalShopId: catalogue.connection.externalShopId, receiptId: String(value.receipt_id) } } });
    return receipts.get(actor, workspaceId, record.orderId);
  }
  const order = await ingest(); assert.equal(order.lines.length, 1); const line = order.lines[0]; assert.equal(line.mappingStatus, "matched"); assert.equal(line.variantId, catalogue.a4.id);
  const refunds = createOrderRefundService({ database, now }), cases = createCustomerCaseService({ database, now }), caseEvidence = createCustomerCaseEvidenceService({ database, storage: context.store.storage, now });
  async function proposeRefund(amountMinor = 500, reference = "PP038 proposed fixture refund") {
    const before = new Set((await refunds.detail(actor, workspaceId, order.order.id)).refunds.map((item) => item.id));
    const saved = await refunds.save(actor, workspaceId, order.order.id, { expectedRevision: 0, amountMinor, currency: "GBP", lines: [{ lineId: line.id, quantity: 1 }], reason: reference, requestKey: randomUUID() }), proposed = saved.refunds.find((item) => !before.has(item.id))!; assert.ok(proposed);
    await refunds.requestReview(actor, workspaceId, order.order.id, proposed.id, { revision: 1, approverId: actor.id, dueDate: "2026-12-06", changeSummary: "Review the exact original-payment refund. Approval is distinct from external completion.", requestKey: randomUUID() });
    return refunds.review(actor, workspaceId, order.order.id, proposed.revisions[0].id);
  }
  async function approveRefund(revisionId: string) {
    const review = await refunds.review(actor, workspaceId, order.order.id, revisionId);
    return refunds.decide(actor, workspaceId, order.order.id, revisionId, { snapshotHash: review.revision.snapshotHash, decision: "approved", reason: "Owner approves the exact local fixture proposal. No money is moved by this decision.", requestKey: randomUUID() });
  }
  async function confirmRefund(revisionId: string, reference: string, completedAt = dates.refund) {
    const review = await refunds.review(actor, workspaceId, order.order.id, revisionId);
    return refunds.recordExternal(actor, workspaceId, order.order.id, revisionId, { snapshotHash: review.revision.snapshotHash, channel: "etsy_manual", externalReference: reference, outcome: "confirmed", completedAt, evidence: "Merchant checked this exact local fixture channel reference and completion time; no live money was returned.", confirmed: true, requestKey: randomUUID() });
  }
  async function approvedReprint(costMinor = 600) {
    let customerCase = await cases.create(actor, workspaceId, { shopId, kind: "quality", title: "Kingfisher replacement financial evidence", enquiry: "The local fixture merchant recorded a one-copy remedy; no new supplier order is placed.", orderId: order.order.id, lineId: line.id, assigneeId: actor.id, responseDeadline: "2026-12-06T12:00:00Z", nextAction: "Confirm the actual supplier replacement charge separately from consent.", requestKey: randomUUID() });
    const photo = await caseEvidence.upload(actor, workspaceId, customerCase.record.id, { filename: "Kingfisher-fixture-reprint-inspection.png", contentType: "image/png", bytes: await customerDamagePhoto(), requestKey: randomUUID() });
    customerCase = await cases.saveReplacement(actor, workspaceId, customerCase.record.id, { expectedRevision: 0, quantity: 1, reason: "A genuine fixture one-copy reprint proposal with a separately evidenced later charge.", evidenceIds: [photo.id], costMinor, currency: "GBP", requestKey: randomUUID() });
    customerCase = await cases.requestReplacementReview(actor, workspaceId, customerCase.record.id, { revision: 1, dueDate: "2026-12-06", changeSummary: "Consent to this exact remedy is not evidence that its supplier cost has been incurred.", requestKey: randomUUID() });
    const revision = customerCase.replacements[0];
    const review = await cases.decideReplacement(actor, workspaceId, customerCase.record.id, revision.revisionId, { snapshotHash: revision.snapshotHash, decision: "approved", reason: "Owner consents to this exact one-copy fixture proposal; no reprint order or charge was created by approval.", requestKey: randomUUID() });
    return { customerCase: await cases.detail(actor, workspaceId, customerCase.record.id), review, photo };
  }
  return { ...catalogue, dates, now, setTime, approvedPrice, profileId: profile.profile.id, pricing, connection, receipts, receiptWorker, order, line, raw, ingest, refunds, cases, caseEvidence, proposeRefund, approveRefund, confirmRefund, approvedReprint };
}
