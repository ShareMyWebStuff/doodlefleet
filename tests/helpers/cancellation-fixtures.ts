import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createOrderCancellationService } from "../../lib/order-cancellations/service";
import { createOrderRefundService } from "../../lib/order-refunds/service";
import { currentBuyerProof } from "./buyer-proof-fixtures";
import { readyCustomerCaseCatalogue } from "./customer-case-fixtures";
import { etsyRawReceipt, etsyRawTransaction } from "./etsy-receipt-fixtures";
import { readinessFixtureIds } from "./order-readiness-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

/** New sales reuse genuine PP031 mappings, PP033 private proof bytes and PP034
 * encrypted supplier sessions. Monetary fixtures have explicit zero shipping. */
export async function readyCancellationCatalogue(context: SceneFixtureContext, shopId: string) {
  const retained = await readyCustomerCaseCatalogue(context, shopId), { database, actor, workspaceId } = context;
  let serial = 0;
  async function newSale(input: { mixed?: boolean } = {}) {
    const number = ++serial, mixed = input.mixed !== false, receiptId = String(38100000 + number), kingfisherTransactionId = String(48100000 + number * 10 + 1), nurseryTransactionId = String(48100000 + number * 10 + 2);
    const transactions = [etsyRawTransaction({ id: kingfisherTransactionId, receiptId, listingId: readinessFixtureIds.kingfisherListing, productId: readinessFixtureIds.kingfisherVariation, sku: retained.kingfisher.variants[0].sku, title: "Kingfisher A4 print", quantity: 2, priceMinor: 2000 })];
    if (mixed) transactions.push(etsyRawTransaction({ id: nurseryTransactionId, receiptId, listingId: readinessFixtureIds.nurseryListing, productId: readinessFixtureIds.nurseryVariation, sku: retained.nurseryVariant.sku, title: "Personalised nursery print", quantity: 1, priceMinor: 2000 }));
    const raw = etsyRawReceipt({ id: receiptId, transactions }); raw.subtotal.amount = mixed ? "6000" : "4000"; raw.total_price.amount = raw.subtotal.amount; raw.grandtotal.amount = raw.subtotal.amount; raw.total_shipping_cost.amount = "0";
    retained.connection.setRows([...retained.connection.rows(), raw]); const order = await retained.ingest(receiptId), kingfisherLine = order.lines.find((line) => line.transactionId === kingfisherTransactionId)!, nurseryLine = order.lines.find((line) => line.transactionId === nurseryTransactionId) ?? null;
    await retained.readinessService.saveBuyer(actor, workspaceId, order.order.id, { ...retained.buyer, personalisation: nurseryLine ? { [nurseryTransactionId]: "\u00c9lodie" } : {}, reference: "Merchant confirmed the exact local cancellation-fixture receipt lines, address and any personalised wording. No live customer or order exists.", requestKey: randomUUID() });
    let proofVersionId: string | null = null, productionHash: string | null = null;
    if (nurseryLine) { await retained.generate(null, "Prepare the exact private nursery file before the queued cancellation fixture.", nurseryLine.id); const detail = await retained.drain(nurseryLine.id), version = currentBuyerProof(detail), shared = await retained.share(detail); await retained.proofService.decide(shared.token, nurseryLine.id, version.id, { decision: "approved", comment: "The fixture buyer approves this exact private production file.", confirmed: true, requestKey: randomUUID() }); proofVersionId = version.id; productionHash = version.production.checksum; }
    assert.equal((await retained.readinessService.get(actor, workspaceId, order.order.id)).ready, true);
    const reviewed = await retained.supplierOrders.review(actor, workspaceId, order.order.id); assert.equal(reviewed.eligible, true); const queued = await retained.supplierOrders.confirm(actor, workspaceId, order.order.id, { fingerprint: reviewed.fingerprint, confirmed: true, requestKey: randomUUID() }); assert.equal(queued.intent!.status, "queued"); assert.equal(queued.intent!.sendStartedAt, null);
    return { order, orderId: order.order.id, receiptId, kingfisherLine, nurseryLine, proofVersionId, productionHash, reference: queued.intent!.externalReference, intentId: queued.intent!.id, raw };
  }
  async function submit(target: Awaited<ReturnType<typeof newSale>>) {
    for (let attempt = 0; attempt < 8; attempt++) { const review = await retained.supplierOrders.review(actor, workspaceId, target.orderId); if (review.intent!.status === "submitted") return review; await retained.worker().runOnce(); }
    throw new Error("The local supplier fixture did not confirm its exact accepted order.");
  }
  async function newProductionSale() {
    const target = await newSale({ mixed: false }); await submit(target); retained.transport.observe(target.reference, { status: "In Production", paid: true }); await retained.supplierOrders.refresh(actor, workspaceId, target.orderId, { requestKey: randomUUID() }); await retained.worker().runOnce(); await retained.tracking.refresh(actor, workspaceId, target.orderId, { requestKey: randomUUID() }); await retained.trackingWorker().runOnce(); const progress = await retained.tracking.detail(actor, workspaceId, target.orderId); assert.equal(progress.tracking.stage, "in_production"); return { ...target, progress };
  }
  const productionForty = await newProductionSale(), queuedMixed = await newSale();
  const cancellations = createOrderCancellationService({ database, now: context.now }), refunds = createOrderRefundService({ database, now: context.now });
  return { ...retained, productionForty, queuedMixed, newSale, submit, newProductionSale, cancellations, refunds, database };
}
