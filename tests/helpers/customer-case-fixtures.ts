import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createCustomerCaseService } from "../../lib/customer-cases/service";
import { createCustomerCaseEvidenceService } from "../../lib/customer-cases/evidence";
import { currentBuyerProof } from "./buyer-proof-fixtures";
import { etsyRawReceipt, etsyRawTransaction } from "./etsy-receipt-fixtures";
import { readinessFixtureIds } from "./order-readiness-fixtures";
import { readySupplierTrackingCatalogue } from "./supplier-tracking-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

/** Genuine PP031 Kingfisher quantity two, a separately proved nursery line,
 * and two explicitly inspected/delivered PP035 parcels. No live provider I/O. */
export async function readyCustomerCaseCatalogue(context: SceneFixtureContext, shopId: string) {
  const retained = await readySupplierTrackingCatalogue(context, shopId), { database, actor, workspaceId } = context, now = context.now ?? (() => new Date());
  const mapped = await retained.supplier.mapVariant(actor, workspaceId, retained.kingfisher.product.id, retained.kingfisher.variants[0].id, { market: "GB", optionId: retained.supplierOption.option.id, printApprovalId: retained.print.approvalId }); assert.equal(mapped.eligibility.productionReady, true);
  const receiptId = "36100001", kingfisherTransactionId = "46100001", nurseryTransactionId = "46100002";
  const raw = etsyRawReceipt({ id: receiptId, transactions: [
    etsyRawTransaction({ id: kingfisherTransactionId, receiptId, listingId: readinessFixtureIds.kingfisherListing, productId: readinessFixtureIds.kingfisherVariation, sku: retained.kingfisher.variants[0].sku, title: "Kingfisher A4 unframed print", quantity: 2, priceMinor: 2000 }),
    etsyRawTransaction({ id: nurseryTransactionId, receiptId, listingId: readinessFixtureIds.nurseryListing, productId: readinessFixtureIds.nurseryVariation, sku: retained.nurseryVariant.sku, title: "Personalised nursery print", quantity: 1, priceMinor: 2000 }),
  ] }); raw.grandtotal.amount = "6300"; raw.subtotal.amount = "6000"; raw.total_price.amount = "6000";
  retained.connection.setRows([...retained.connection.rows(), raw]); const order = await retained.ingest(receiptId), kingfisherLine = order.lines.find((line) => line.transactionId === kingfisherTransactionId)!, nurseryLine = order.lines.find((line) => line.transactionId === nurseryTransactionId)!;
  await retained.readinessService.saveBuyer(actor, workspaceId, order.order.id, { ...retained.buyer, personalisation: { [nurseryTransactionId]: "\u00c9lodie" }, reference: "Fixture merchant confirmed both actual transaction lines and the nursery wording; completeness only, not postal verification.", requestKey: randomUUID() });
  await retained.generate(null, "Prepare the exact nursery production file in the customer-case fixture receipt.", nurseryLine.id); const detail = await retained.drain(nurseryLine.id), proof = currentBuyerProof(detail), link = await retained.share(detail);
  await retained.proofService.decide(link.token, nurseryLine.id, proof.id, { decision: "approved", comment: "The fixture buyer accepts this exact nursery production file.", confirmed: true, requestKey: randomUUID() });
  assert.equal((await retained.readinessService.get(actor, workspaceId, order.order.id)).ready, true);
  const reviewed = await retained.supplierOrders.review(actor, workspaceId, order.order.id); assert.equal(reviewed.lines.length, 2); assert.equal(reviewed.eligible, true);
  await retained.supplierOrders.confirm(actor, workspaceId, order.order.id, { fingerprint: reviewed.fingerprint, confirmed: true, requestKey: randomUUID() }); await retained.worker().runOnce();
  const accepted = await retained.supplierOrders.review(actor, workspaceId, order.order.id); assert.equal(accepted.intent!.status, "submitted"); const reference = accepted.intent!.externalReference;
  retained.transport.observe(reference, { status: "Shipped", paid: true, tracking: "RMCASEKINGFISHERGB", carrier: "Royal Mail" }); await retained.tracking.refresh(actor, workspaceId, order.order.id, { requestKey: randomUUID() }); await retained.trackingWorker().runOnce();
  for (const parcel of [{ reference: "CASE-KINGFISHER-PARCEL", tracking: "RMCASEKINGFISHERGB", lineId: kingfisherLine.id, quantity: 2 }, { reference: "CASE-NURSERY-PARCEL", tracking: "RMCASENURSERYGB", lineId: nurseryLine.id, quantity: 1 }]) {
    await retained.tracking.recordParcel(actor, workspaceId, order.order.id, { reference: parcel.reference, stage: "dispatched", carrier: "Royal Mail", tracking: parcel.tracking, scope: [{ lineId: parcel.lineId, quantity: parcel.quantity }], source: "external_confirmation", checkedAt: now().toISOString(), evidence: "The fixture merchant inspected this exact parcel and its transaction quantities outside the order-only supplier API.", confirmed: true, requestKey: randomUUID() });
  }
  let delivered = await retained.tracking.detail(actor, workspaceId, order.order.id);
  for (const parcel of delivered.parcels) delivered = await retained.tracking.recordDelivery(actor, workspaceId, order.order.id, parcel.id, { checkedAt: now().toISOString(), evidence: "The fixture merchant inspected independent carrier delivery evidence for this exact parcel. No live parcel or carrier call exists.", requestKey: randomUUID() });
  assert.equal(delivered.allPhysicalDelivered, true); assert.equal(delivered.parcels.length, 2); assert.equal(retained.etsy.calls.filter((call) => call.method === "POST").length, 0);
  const kingfisherParcel = delivered.parcels.find((parcel) => parcel.scope.some((item) => item.lineId === kingfisherLine.id))!, nurseryParcel = delivered.parcels.find((parcel) => parcel.scope.some((item) => item.lineId === nurseryLine.id))!;
  const cases = createCustomerCaseService({ database, now }), caseEvidence = createCustomerCaseEvidenceService({ database, storage: context.store.storage, now });
  return { ...retained, delivered, damagedOrder: order, kingfisherLine, nurseryLine, kingfisherParcel, nurseryParcel, receiptId, database, cases, caseEvidence, damagePhotoBytes: await customerDamagePhoto() };
}

export function customerDamagePhoto() { return sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#c9c0b1"/><rect x="100" y="35" width="360" height="410" fill="#f4eee2"/><path d="M170 350V180l65-80 90 45-55 65v140z" fill="#197d9c"/><path d="M410 35h50v50z" fill="#897e70"/><path d="M410 35l50 50" stroke="#6a5143" stroke-width="5"/><text x="20" y="465" font-size="17">Local damaged-corner evidence fixture</text></svg>')).png().toBuffer(); }
