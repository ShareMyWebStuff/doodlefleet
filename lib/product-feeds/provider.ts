import "server-only";

/** A provider is injected on the server. No deployment setting can promote
 * fixture receipts to live merchant-account evidence. */
export type ProductFeedProviderKind = "fixture" | "live";
export type ProductFeedProviderContext = {
  workspaceId: string;
  actorId: string;
  accountId: string;
  dataSourceId: string;
  verifiedDomain: string;
};
export type ProductFeedProviderAccount = {
  accountId: string;
  dataSourceId: string;
  verifiedDomain: string;
  canManageProducts: true;
  canReadStatus: true;
  domainVerified: true;
};
export type ProductFeedDeliveryInput = {
  reference: string;
  workspaceId: string;
  accountId: string;
  dataSourceId: string;
  versionId: string;
  manifestHash: string;
  feed: { bytes: Buffer; sha256: string; contentType: "text/tab-separated-values" };
  offerIds: string[];
  removedOfferIds: string[];
};
export type ProductFeedDeliveryReceipt = {
  deliveryId: string;
  reference: string;
  accountId: string;
  dataSourceId: string;
  versionId: string;
  manifestHash: string;
  feedSha256: string;
  acceptedAt: string;
};
export type ProductFeedDeliveryLookup = Omit<ProductFeedDeliveryInput, "workspaceId" | "feed" | "offerIds" | "removedOfferIds"> & { feedSha256: string };
export type ProductFeedDeliveryLookupResult =
  | { outcome: "found"; receipt: ProductFeedDeliveryReceipt }
  | { outcome: "not_found" | "unknown" };
export type ProductFeedItemHealth = {
  offerId: string;
  status: "pending" | "approved" | "disapproved" | "removed";
  issueCodes: string[];
  landingPage: "available" | "unavailable" | "unknown";
  image: "available" | "unavailable" | "unknown";
};
export type ProductFeedHealthInput = {
  accountId: string;
  dataSourceId: string;
  offerIds: string[];
};
export type ProductFeedHealthResult = {
  accountId: string;
  dataSourceId: string;
  checkedAt: string;
  items: ProductFeedItemHealth[];
};

export interface ProductFeedProvider {
  readonly key: string;
  readonly kind: ProductFeedProviderKind;
  authorize(context: ProductFeedProviderContext): Promise<ProductFeedProviderAccount>;
  deliver(input: ProductFeedDeliveryInput): Promise<ProductFeedDeliveryReceipt>;
  findDelivery(input: ProductFeedDeliveryLookup): Promise<ProductFeedDeliveryLookupResult>;
  checkItems(input: ProductFeedHealthInput): Promise<ProductFeedHealthResult>;
}

/** Rejected means the provider proves no update was accepted. A timeout or an
 * unclassified error is uncertain and must be reconciled before another send.
 * Never retain arbitrary provider messages, payloads or credentials here. */
export class ProductFeedProviderError extends Error {
  constructor(readonly kind: "rejected" | "temporary_before_send" | "unknown", readonly safeCode = "provider_failure") {
    super(kind === "rejected" ? "The provider confirmed that no feed update was accepted." : kind === "temporary_before_send" ? "The provider could not complete its preflight check." : "The feed delivery outcome needs reconciliation.");
    this.name = "ProductFeedProviderError";
  }
}

export function productFeedReceiptMatches(receipt: ProductFeedDeliveryReceipt, expected: ProductFeedDeliveryLookup) {
  const acceptedAt = receipt && typeof receipt.acceptedAt === "string" ? new Date(receipt.acceptedAt) : null;
  return Boolean(receipt && typeof receipt.deliveryId === "string" && receipt.deliveryId.length > 0 && receipt.deliveryId.length <= 500 && !/[\u0000-\u0020\u007f]/u.test(receipt.deliveryId) && acceptedAt && Number.isFinite(acceptedAt.getTime()) && receipt.reference === expected.reference && receipt.accountId === expected.accountId && receipt.dataSourceId === expected.dataSourceId && receipt.versionId === expected.versionId && receipt.manifestHash === expected.manifestHash && receipt.feedSha256 === expected.feedSha256);
}

/** The implemented live route is an owner-downloaded TSV followed by recorded
 * external delivery evidence. A live API adapter requires a separate reviewed
 * account/OAuth implementation; this registry intentionally supplies none. */
export function configuredProductFeedProviders(): ProductFeedProvider[] { return []; }
