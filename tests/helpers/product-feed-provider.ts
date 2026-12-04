import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ProductFeedProviderError, type ProductFeedDeliveryInput, type ProductFeedDeliveryReceipt, type ProductFeedItemHealth, type ProductFeedProvider } from "../../lib/product-feeds/provider";

type Failure = "lost_response" | "temporary_before_send" | "rejected" | "unknown_exception";
/** Private fixture transport. It never fetches a product/image URL, contacts a
 * merchant account, or supplies an adapter through deployment configuration. */
export function fixtureProductFeedProvider(options: { workspaceId: string; now: () => Date; key?: string }) {
  const deliveries = new Map<string, ProductFeedDeliveryReceipt>(), inputs = new Map<string, ProductFeedDeliveryInput>(), items = new Map<string, ProductFeedItemHealth>();
  const calls: { operation: "authorize" | "deliver" | "find" | "health"; reference?: string; offerIds?: string[] }[] = [];
  let nextFailure: Failure | null = null, unknownLookup = false, denyAuthorization = false, failHealth = false, healthCheckedAt: string | null = null;
  const provider: ProductFeedProvider = {
    key: options.key ?? "fixture-product-feed", kind: "fixture",
    async authorize(context) {
      calls.push({ operation: "authorize" });
      if (denyAuthorization || context.workspaceId !== options.workspaceId || !context.accountId || !context.dataSourceId || !context.verifiedDomain.startsWith("https://")) throw new ProductFeedProviderError("rejected", "fixture_account_not_authorised");
      return { accountId: context.accountId, dataSourceId: context.dataSourceId, verifiedDomain: context.verifiedDomain, canManageProducts: true, canReadStatus: true, domainVerified: true };
    },
    async deliver(input) {
      calls.push({ operation: "deliver", reference: input.reference, offerIds: [...input.offerIds] });
      assert.equal(input.workspaceId, options.workspaceId); assert.equal(createHash("sha256").update(input.feed.bytes).digest("hex"), input.feed.sha256);
      const failure = nextFailure; nextFailure = null;
      if (failure === "temporary_before_send" || failure === "rejected") throw new ProductFeedProviderError(failure, "fixture_confirmed_no_delivery");
      if (failure === "unknown_exception") throw new Error("fixture-private-provider-credential-body-must-not-be-logged");
      let receipt = deliveries.get(input.reference);
      if (!receipt) {
        receipt = { deliveryId: "fixture-feed-" + (deliveries.size + 1), reference: input.reference, accountId: input.accountId, dataSourceId: input.dataSourceId, versionId: input.versionId, manifestHash: input.manifestHash, feedSha256: input.feed.sha256, acceptedAt: options.now().toISOString() };
        deliveries.set(input.reference, receipt); inputs.set(input.reference, { ...input, feed: { ...input.feed, bytes: Buffer.from(input.feed.bytes) }, offerIds: [...input.offerIds], removedOfferIds: [...input.removedOfferIds] });
        for (const offerId of input.offerIds) if (!items.has(offerId)) items.set(offerId, { offerId, status: "pending", issueCodes: [], landingPage: "available", image: "available" });
        for (const offerId of input.removedOfferIds) items.set(offerId, { offerId, status: "removed", issueCodes: [], landingPage: "unknown", image: "unknown" });
      }
      if (failure === "lost_response") throw new ProductFeedProviderError("unknown", "fixture_response_lost");
      return { ...receipt };
    },
    async findDelivery(input) {
      calls.push({ operation: "find", reference: input.reference });
      if (unknownLookup) return { outcome: "unknown" };
      const receipt = deliveries.get(input.reference);
      return receipt && receipt.accountId === input.accountId && receipt.dataSourceId === input.dataSourceId ? { outcome: "found", receipt: { ...receipt } } : { outcome: "not_found" };
    },
    async checkItems(input) {
      calls.push({ operation: "health", offerIds: [...input.offerIds] });
      if (failHealth) throw new ProductFeedProviderError("temporary_before_send", "fixture_health_unavailable");
      return { accountId: input.accountId, dataSourceId: input.dataSourceId, checkedAt: healthCheckedAt ?? options.now().toISOString(), items: input.offerIds.map((offerId) => structuredClone(items.get(offerId) ?? { offerId, status: "pending", issueCodes: [], landingPage: "unknown", image: "unknown" })) };
    },
  };
  return { provider, deliveries, inputs, items, calls,
    failNext(failure: Failure) { nextFailure = failure; },
    setUnknownLookup(value: boolean) { unknownLookup = value; },
    setAuthorised(value: boolean) { denyAuthorization = !value; },
    setHealthFailure(value: boolean) { failHealth = value; },
    setHealthCheckedAt(value: string | null) { healthCheckedAt = value; },
    setItem(offerId: string, value: Partial<Omit<ProductFeedItemHealth, "offerId">>) { items.set(offerId, { offerId, status: "pending", issueCodes: [], landingPage: "available", image: "available", ...items.get(offerId), ...value }); },
    deliveryCalls() { return calls.filter((call) => call.operation === "deliver").length; },
    lookupCalls() { return calls.filter((call) => call.operation === "find").length; },
  };
}
