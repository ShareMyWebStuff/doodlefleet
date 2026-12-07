import "server-only";

import { createHash } from "node:crypto";
import { ETSY_IMPORT_SCOPES, type EtsyConfiguration } from "@/lib/etsy/config";
import { createEtsyListingRequester, EtsyPublishError, type EtsyPublishContext } from "@/lib/etsy/publish-provider";

export type EtsyLifecycleAction = "activate" | "deactivate" | "delete";
export type EtsyLifecycleSnapshot = {
  listingId: string; shopId: string; title: string; state: string; endingTimestamp: number | null;
  protectedEvidence: Record<string, unknown>; contentHash: string; fingerprint: string;
};
export type EtsyLifecycleFailureKind = "permission" | "stale" | "unsupported" | "outcome_unknown" | "retryable" | "preservation";
const failureMessages: Record<EtsyLifecycleFailureKind, string> = {
  permission: "Current Etsy approval or seller consent does not permit this action. Review this shop's connection permissions.",
  stale: "The Etsy listing changed after this preview. Review its current values and prepare a new confirmation.",
  unsupported: "This Etsy state cannot use this action safely. Review the listing and any renewal requirements on Etsy.",
  outcome_unknown: "Etsy may have applied this action. Check the saved result with Etsy before attempting another change.",
  retryable: "Etsy could not complete this check. Retry the read-only check later.",
  preservation: "Etsy's readback changed other listing content. Review the retained evidence before any further action.",
};
export class EtsyLifecycleProviderError extends Error {
  constructor(readonly kind: EtsyLifecycleFailureKind) { super(failureMessages[kind]); this.name = "EtsyLifecycleProviderError"; }
}
export interface EtsyLifecycleSession {
  context: EtsyPublishContext;
  read(listingId: string): Promise<EtsyLifecycleSnapshot | null>;
  apply(listingId: string, action: EtsyLifecycleAction, expected: EtsyLifecycleSnapshot): Promise<EtsyLifecycleSnapshot | null>;
}
export const ETSY_LIFECYCLE_SOURCES = [
  "https://developers.etsy.com/documentation/reference/#operation/updateListing",
  "https://developers.etsy.com/documentation/reference/#operation/deleteListing",
  "https://developers.etsy.com/documentation/tutorials/listings/",
  "https://help.etsy.com/hc/en-us/articles/360000336187-How-to-Deactivate-a-Listing",
  "https://help.etsy.com/hc/en-us/articles/360000344008-How-to-Delete-a-Listing",
] as const;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Etsy evidence.");
  return value as Record<string, unknown>;
}
function id(value: unknown): string {
  const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== "string" || !/^[1-9]\d{0,18}$/u.test(text) || BigInt(text) > 9_223_372_036_854_775_807n) throw new EtsyLifecycleProviderError("stale");
  return text;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
export function lifecycleHash(value: unknown): string { return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex"); }
export function lifecycleEligibility(snapshot: EtsyLifecycleSnapshot, action: EtsyLifecycleAction, at = new Date()): string | null {
  if (action === "deactivate") return snapshot.state === "active" ? null : "Only an active Etsy listing can be deactivated.";
  if (action === "activate") {
    if (snapshot.state !== "inactive") return "Only an inactive Etsy listing can be reactivated here. New drafts use publication; sold-out listings require an inventory and renewal decision on Etsy.";
    if (snapshot.endingTimestamp === null || snapshot.endingTimestamp * 1000 <= at.getTime()) return "This listing may require paid renewal. Review and renew it on Etsy before using reactivation here; this action never renews or changes inventory.";
    return null;
  }
  return ["active", "inactive", "draft", "sold_out", "expired"].includes(snapshot.state) ? null : "Etsy does not support permanent deletion from this listing state.";
}
function classify(error: unknown): never {
  if (error instanceof EtsyLifecycleProviderError) throw error;
  if (error instanceof EtsyPublishError) throw new EtsyLifecycleProviderError(error.kind === "validation" ? "unsupported" : error.kind);
  throw error;
}
export function createEtsyLifecycleProvider(configuration: EtsyConfiguration, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number; now?: () => Date } = {}) {
  return { session(accessToken: string, context: EtsyPublishContext, hooks: { beforeRequest?: () => Promise<void>; grantedScopes?: readonly string[] } = {}): EtsyLifecycleSession {
    const shopId = id(context.externalShopId);
    const request = createEtsyListingRequester(configuration, { ...options, accessToken, externalShopId: shopId, beforeRequest: hooks.beforeRequest, grantedScopes: hooks.grantedScopes ?? [] });
    async function read(listingId: string): Promise<EtsyLifecycleSnapshot | null> {
      const listing = await request("lifecycle_read", "GET", `/v3/application/listings/${id(listingId)}?legacy=false`, undefined, object, undefined, ETSY_IMPORT_SCOPES, () => null);
      if (!listing) return null;
      if (id(listing.listing_id) !== listingId || id(listing.shop_id) !== shopId || typeof listing.title !== "string" || !listing.title.trim() || listing.title.length > 200 || typeof listing.state !== "string") throw new EtsyLifecycleProviderError("stale");
      const inventory = await request("lifecycle_inventory", "GET", `/v3/application/listings/${listingId}/inventory?show_deleted=false&legacy=false`, undefined, object, undefined, ETSY_IMPORT_SCOPES, () => null);
      const images = await request("lifecycle_images", "GET", `/v3/application/listings/${listingId}/images`, undefined, (value) => { const response = object(value); if (!Array.isArray(response.results)) throw new Error("Invalid image evidence."); return response.results; }, undefined, ETSY_IMPORT_SCOPES);
      const fields = ["title", "description", "tags", "materials", "quantity", "price", "who_made", "when_made", "is_supply", "type", "taxonomy_id", "shipping_profile_id", "readiness_state_id", "return_policy_id", "should_auto_renew", "is_taxable", "production_partner_ids", "personalization", "personalizations", "is_customizable", "shop_section_id"];
      const protectedInventory = inventory ? Object.fromEntries(Object.entries(inventory).filter(([key]) => key !== "listing")) : null;
      const protectedEvidence = { listing: Object.fromEntries(fields.filter((field) => Object.hasOwn(listing, field)).map((field) => [field, listing[field]])), inventory: protectedInventory, images };
      const endingTimestamp = typeof listing.ending_timestamp === "number" && Number.isSafeInteger(listing.ending_timestamp) && listing.ending_timestamp > 0 ? listing.ending_timestamp : null;
      const contentHash = lifecycleHash(protectedEvidence), core = { listingId, shopId, title: listing.title, state: listing.state, endingTimestamp, protectedEvidence, contentHash };
      return { ...core, fingerprint: lifecycleHash(core) };
    }
    return {
      context: { ...context },
      async read(listingId) { try { return await read(listingId); } catch (error) { classify(error); } },
      async apply(listingId, action, expected) {
        try {
          if (!["activate", "deactivate", "delete"].includes(action) || expected.listingId !== id(listingId) || expected.shopId !== shopId) throw new EtsyLifecycleProviderError("stale");
          const before = await read(listingId);
          if (!before || before.fingerprint !== expected.fingerprint) throw new EtsyLifecycleProviderError("stale");
          if (lifecycleEligibility(before, action, options.now?.() ?? new Date())) throw new EtsyLifecycleProviderError("unsupported");
          if (action === "delete") {
            await request("lifecycle_delete", "DELETE", `/v3/application/listings/${listingId}`, undefined, (value) => { if (value !== null) throw new Error("Expected deletion confirmation."); }, undefined, ["shops_r", "listings_r", "listings_d"]);
            return null;
          }
          const state = action === "activate" ? "active" : "inactive";
          await request("lifecycle_state", "PATCH", `/v3/application/shops/${shopId}/listings/${listingId}?legacy=false`, new URLSearchParams({ state }).toString(), object, "application/x-www-form-urlencoded; charset=utf-8", ["shops_r", "listings_r", "listings_w"]);
          let after: EtsyLifecycleSnapshot | null;
          try { after = await read(listingId); } catch { throw new EtsyLifecycleProviderError("outcome_unknown"); }
          if (!after || after.state !== state) throw new EtsyLifecycleProviderError("outcome_unknown");
          if (after.contentHash !== before.contentHash) throw new EtsyLifecycleProviderError("preservation");
          return after;
        } catch (error) { classify(error); }
      },
    };
  } };
}
