import "server-only";

export type EbayPilotOrigin = "fixture" | "sandbox" | "live";
export type EbayPilotOperationKind = "listing" | "paid_order" | "dispatch" | "cancellation";
export type EbayPilotFinancialCategory = "gross" | "discount" | "buyer_postage" | "tax" | "marketplace_fee" | "supplier_production" | "supplier_postage" | "supplier_charge" | "refund";
export type EbayPilotFinancialFact = {
  source: string; reference: string; category: EbayPilotFinancialCategory;
  amountMinor: number; currency: string; occurredAt: string;
  externalOrderId?: string; externalLineId?: string;
};
export type EbayPilotOrderReceipt = {
  externalOrderId: string; sourceUpdatedAt: string; purchaseAt: string;
  paid: boolean; cancelled: boolean; currency: string;
  lines: { externalLineId: string; externalListingId: string; sku: string; quantity: number; unitPriceMinor: number; currency: string }[];
};
export type EbayPilotShipmentReceipt = {
  externalOrderId: string; externalShipmentId: string; carrier: string; trackingNumber: string;
  externalSupplierOrderId: string; externalParcelId: string;
  dispatchedAt: string; channelConfirmedAt: string;
  lines: { externalLineId: string; quantity: number; supplierOptionId: string; approvedFileId?: string; approvedFileSha256?: string }[];
};
export type EbayPilotReceipt = {
  kind: EbayPilotOperationKind; reference: string; accountId: string; confirmedAt: string;
  listing?: { externalListingId: string; url: string; state: "active" };
  order?: EbayPilotOrderReceipt;
  shipment?: EbayPilotShipmentReceipt;
  cancellation?: { externalOrderId: string; externalCancellationId: string; cancelledAt: string; status: "cancelled" };
  financial?: EbayPilotFinancialFact[];
};
export type EbayPilotProviderInput = {
  kind: EbayPilotOperationKind; reference: string; accountId: string;
  workspaceId: string; shopId: string; payload: Record<string, unknown>; signal: AbortSignal;
};
export type EbayPilotLookup = { status: "found"; receipt: EbayPilotReceipt } | { status: "not_found"; definitive: true } | { status: "unknown" };
export type EbayPilotRemoteListing = { externalListingId: string; title: string; description: string; variants: { sku: string; priceMinor: number; currency: string; quantity: number }[] };
export type EbayPilotRemoteObservation = { checkedAt: string; status: "absent" | "existing" | "unknown"; listing?: EbayPilotRemoteListing; fingerprint: string };
export interface EbayPilotProvider {
  readonly key: string;
  /** This server-created adapter fixes provenance. A request label cannot
   * promote synthetic evidence to a sandbox or live channel result. */
  readonly origin: EbayPilotOrigin;
  authorize(input: { workspaceId: string; shopId: string; accountId: string; signal: AbortSignal }): Promise<{ accountId: string; permissions: EbayPilotOperationKind[] }>;
  inspectListing(input: { accountId: string; marketplaceId: string; skus: string[]; signal: AbortSignal }): Promise<EbayPilotRemoteObservation>;
  execute(input: EbayPilotProviderInput): Promise<EbayPilotReceipt>;
  lookup(input: EbayPilotProviderInput): Promise<EbayPilotLookup>;
}
export class EbayPilotProviderError extends Error {
  constructor(readonly kind: "known_not_sent" | "rejected" | "unknown" | "temporary", readonly safeCode: string) { super("The eBay pilot operation needs attention."); this.name = "EbayPilotProviderError"; }
}
/** No live integration is enabled by an environment flag or a submitted
 * provider/origin string. A future permitted adapter must be registered here
 * after its credentials, scopes and exact operations have been verified. */
export function configuredEbayPilotProviders(): readonly EbayPilotProvider[] { return []; }
export function ebayPilotProvider(providers: readonly EbayPilotProvider[], key: string, origin?: string) {
  const provider = providers.find(candidate => candidate.key === key);
  if (!provider || origin !== undefined && provider.origin !== origin) throw new EbayPilotProviderError("known_not_sent", "provider_not_configured");
  return provider;
}
