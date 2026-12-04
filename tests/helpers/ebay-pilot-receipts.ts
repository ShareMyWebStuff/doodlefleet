import assert from "node:assert/strict";
import type { EbayPilotScope, EbayPilotSource } from "../../lib/ebay-pilot/policy";
import type { EbayPilotFinancialFact, EbayPilotProviderInput, EbayPilotReceipt } from "../../lib/ebay-pilot/provider";
type Payload = { source: EbayPilotSource; scope: EbayPilotScope; externalListing: { id: string; url: string } | null; externalOrder: { id: string; lines: { id: string; externalLineId: string; variantId: string; sku: string; quantity: number; unitPriceMinor: number; currency: string }[] } | null; production: { variantId: string; supplierOptionId: string; printApprovalId: string; approvedFileId: string; approvedFileSha256: string }[] };
export const ebayFixtureIds = { listing: "158000000001", shippedOrder: "PP058-EBAY-SHIPPED-ORDER", cancelledOrder: "PP058-EBAY-CANCELLED-ORDER" } as const;
/** Synthetic provider observations are generated only inside this injected
 * server adapter. No receipt contains buyer names, addresses or credentials. */
export function ebayPilotReceiptFactory(now: () => Date) {
  return (input: EbayPilotProviderInput): EbayPilotReceipt => {
    const payload = input.payload as unknown as Payload, at = now().toISOString(), receipt: EbayPilotReceipt = { kind: input.kind, reference: input.reference, accountId: input.accountId, confirmedAt: at };
    if (input.kind === "listing") return { ...receipt, listing: { externalListingId: ebayFixtureIds.listing, url: "https://ebay-fixture.example.test/itm/" + ebayFixtureIds.listing, state: "active" } };
    const externalOrderId = payload.scope.scenario === "cancelled" ? ebayFixtureIds.cancelledOrder : ebayFixtureIds.shippedOrder;
    if (input.kind === "paid_order") {
      const variant = payload.source.variants.find(row => row.variantId === payload.scope.variantId); assert.ok(variant); assert.ok(payload.externalListing); const externalLineId = externalOrderId + "-LINE-1", amount = variant.priceMinor * payload.scope.quantity;
      const financial: EbayPilotFinancialFact[] = [["gross", amount], ["buyer_postage", 300], ["marketplace_fee", 200], ["tax", 0]].map(([category, amountMinor]) => ({ source: "ebay_statement", reference: externalOrderId + ":" + category, category: category as EbayPilotFinancialFact["category"], amountMinor: Number(amountMinor), currency: variant.currency, occurredAt: at, externalOrderId, externalLineId }));
      return { ...receipt, order: { externalOrderId, purchaseAt: at, sourceUpdatedAt: at, paid: true, cancelled: false, currency: variant.currency, lines: [{ externalLineId, externalListingId: payload.externalListing.id, sku: variant.sku, quantity: payload.scope.quantity, unitPriceMinor: variant.priceMinor, currency: variant.currency }] }, financial };
    }
    assert.ok(payload.externalOrder);
    if (input.kind === "cancellation") return { ...receipt, cancellation: { externalOrderId: payload.externalOrder.id, externalCancellationId: "PP058-CANCELLATION-1", cancelledAt: at, status: "cancelled" }, financial: [{ source: "ebay_statement", reference: externalOrderId + ":confirmed-refund", category: "refund", amountMinor: payload.externalOrder.lines.reduce((total, line) => total + line.unitPriceMinor * line.quantity, 300), currency: payload.externalOrder.lines[0].currency, occurredAt: at, externalOrderId }] };
    return { ...receipt, shipment: { externalOrderId: payload.externalOrder.id, externalShipmentId: "PP058-EBAY-SHIPMENT-1", externalSupplierOrderId: "PP058-RECORDED-SUPPLIER-ORDER-1", externalParcelId: "PP058-SUPPLIER-PARCEL-1", carrier: "Royal Mail", trackingNumber: "PP058FIXTURETRACKING", dispatchedAt: at, channelConfirmedAt: at, lines: payload.externalOrder.lines.map(line => { const source = payload.production.find(row => row.variantId === line.variantId); assert.ok(source); return { externalLineId: line.externalLineId, quantity: line.quantity, supplierOptionId: source.supplierOptionId, approvedFileId: source.approvedFileId, approvedFileSha256: source.approvedFileSha256 }; }) } };
  };
}
