import "server-only";
import { registerPilotProviderSession } from "@/lib/pilot-runs/origin";

import { assertEtsyConfigured, ETSY_PUBLISH_SCOPES, type EtsyConfiguration } from "@/lib/etsy/config";
import { ETSY_API_ORIGIN } from "@/lib/etsy/provider";
import { ETSY_WHEN_MADE, ETSY_WHO_MADE } from "@/lib/listing-publication/rules";

export type EtsyPublishContext = { shopId: string; shopName: string; externalShopId: string; externalShopName: string; connectionId: string; generation: number };
export type EtsyPublishErrorKind = "permission" | "validation" | "retryable" | "outcome_unknown";
export class EtsyPublishError extends Error {
  constructor(readonly kind: EtsyPublishErrorKind, readonly operation: string, readonly retryAfterSeconds: number | null = null, readonly field: string | null = null, readonly remoteListingId: string | null = null) {
    super(kind === "outcome_unknown" ? "Etsy may have applied this operation. Reconcile its saved remote evidence before retrying; do not create another listing." : kind === "permission" ? "Current Etsy consent or workspace authority does not permit this operation. Reconnect and review the existing job." : kind === "validation" ? "The approved listing cannot be represented safely by this Etsy publishing step. Correct the named field and review it again." : "Etsy could not complete this operation right now. Retry the existing job after the provider's retry period.");
    this.name = "EtsyPublishError";
  }
}
export type EtsyDraftListingInput = {
  title: string; description: string; tags: string[]; quantity: number; priceMinor: number; currency: string;
  taxonomyId: string; whoMade: "i_did" | "collective" | "someone_else"; whenMade: string; isSupply: boolean;
  type: "physical"; shippingProfileId: string; readinessStateId: string; returnPolicyId: string | null;
};
export type EtsyPropertyInput = { propertyId: string; values: string[]; valueIds?: string[]; scaleId?: string | null };
export type EtsyInventoryProperty = { propertyId: string; propertyName: string; values: string[]; valueIds?: string[]; scaleId?: string | null };
export type EtsyInventoryInput = {
  currency: string;
  products: { sku: string; properties: EtsyInventoryProperty[]; offerings: { quantity: number; priceMinor: number; enabled: boolean; readinessStateId: string }[] }[];
  priceOnProperty: string[]; quantityOnProperty: string[]; skuOnProperty: string[]; readinessStateOnProperty: string[];
};
export type EtsyListingEvidence = {
  listingId: string; shopId: string; state: string; type: "physical" | "digital" | null; title: string; description: string; tags: string[];
  quantity: number; priceMinor: number; currency: string; taxonomyId: string; whoMade: string; whenMade: string;
  isSupply: boolean; shippingProfileId: string | null; readinessStateId: string | null; returnPolicyId: string | null;
  createdTimestamp: number; url: string | null;
};
export type EtsyInventoryEvidence = { products: { productId: string; sku: string; properties: EtsyInventoryProperty[]; offerings: { offeringId: string; quantity: number; priceMinor: number; currency: string; enabled: boolean; readinessStateId: string | null }[] }[]; priceOnProperty: string[]; quantityOnProperty: string[]; skuOnProperty: string[]; readinessStateOnProperty: string[] };
export type EtsyImageEvidence = { imageId: string; listingId: string; rank: number; altText: string; width: number | null; height: number | null; url: string | null };
export type EtsyImageUploadInput = { bytes: Uint8Array; contentType: "image/png" | "image/jpeg"; filename: string; rank: number; altText: string } | { existingImageId: string; rank: number; altText: string };
export type EtsyReconciliationInput = { createdAfter: number; excludedListingIds: string[]; expected: EtsyDraftListingInput };
export type EtsyReconciliationEvidence = { complete: true; candidates: { listing: EtsyListingEvidence; exactContent: boolean; mismatches: string[] }[]; automaticIdentityProven: false };
export type EtsyTaxonomyProperty = { propertyId: string; name: string; required: boolean; supportsVariations: boolean; valueIds: string[]; values: string[]; scaleIds: string[] };

/** Server-only, shop-bound capabilities. No credential is returned to callers. */
export interface EtsyPublishSession {
  context: EtsyPublishContext;
  getShop(): Promise<{ shopId: string; name: string; currency: string }>;
  getTaxonomyProperties(taxonomyId: string): Promise<EtsyTaxonomyProperty[]>;
  createDraft(input: EtsyDraftListingInput): Promise<EtsyListingEvidence>;
  updateDraft(listingId: string, input: EtsyDraftListingInput): Promise<EtsyListingEvidence>;
  setProperty(listingId: string, input: EtsyPropertyInput): Promise<void>;
  getProperties(listingId: string): Promise<EtsyPropertyInput[]>;
  replaceInventory(listingId: string, input: EtsyInventoryInput): Promise<EtsyInventoryEvidence>;
  uploadImage(listingId: string, input: EtsyImageUploadInput): Promise<EtsyImageEvidence>;
  deleteImage(listingId: string, imageId: string): Promise<void>;
  activate(listingId: string): Promise<EtsyListingEvidence>;
  getListing(listingId: string): Promise<EtsyListingEvidence>;
  getInventory(listingId: string): Promise<EtsyInventoryEvidence>;
  getImages(listingId: string): Promise<EtsyImageEvidence[]>;
  findDraftCandidates(input: EtsyReconciliationInput): Promise<EtsyReconciliationEvidence>;
}

export const ETSY_PUBLISH_SOURCES = [
  "https://developers.etsy.com/documentation/tutorials/listings/",
  "https://developers.etsy.com/documentation/reference/#operation/createDraftListing",
  "https://developers.etsy.com/documentation/reference/#operation/updateListing",
  "https://developers.etsy.com/documentation/reference/#operation/updateListingInventory",
  "https://developers.etsy.com/documentation/reference/#operation/uploadListingImage",
  "https://github.com/etsy/open-api/discussions/1524",
  "https://developers.etsy.com/documentation/tutorials/personalization-migration/",
  "https://help.etsy.com/hc/en-us/articles/360035902374-Etsy-Fee-Basics?segment=selling",
] as const;
const currencies = ["GBP", "EUR", "USD", "CAD", "AUD"];
function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid provider object."); return value as Record<string, unknown>; }
function identifier(value: unknown): string {
  const result = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof result !== "string" || !/^[1-9]\d{0,18}$/u.test(result) || BigInt(result) > 9_223_372_036_854_775_807n) throw new Error("Invalid provider ID."); return result;
}
function positiveId(value: unknown, operation: string, field: string) { try { return identifier(value); } catch { throw new EtsyPublishError("validation", operation, null, field); } }
function numericId(value: unknown): number { const result = Number(identifier(value)); if (!Number.isSafeInteger(result)) throw new Error("The provider JSON ID cannot be represented exactly."); return result; }
function int(value: unknown, maximum: number, minimum = 0): number { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) throw new Error("Invalid provider number."); return value; }
function string(value: unknown, maximum: number, blank = false): string { if (typeof value !== "string" || !blank && !value.trim() || [...value].length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) throw new Error("Invalid provider text."); return value; }
function optionalId(value: unknown) { return value === null || value === undefined ? null : identifier(value); }
function ids(value: unknown, maximum = 10_000): string[] { if (!Array.isArray(value) || value.length > maximum) throw new Error("Invalid provider IDs."); const result = value.map(identifier); if (new Set(result).size !== result.length) throw new Error("Duplicate provider IDs."); return result; }
function strings(value: unknown, maximum: number, length: number) { if (!Array.isArray(value) || value.length > maximum) throw new Error("Invalid provider text list."); return value.map((item) => string(item, length, true)); }
function money(value: unknown) { const input = record(value), amount = BigInt(int(input.amount, Number.MAX_SAFE_INTEGER)), divisor = BigInt(int(input.divisor, 1_000_000_000, 1)); if (amount * 100n % divisor) throw new Error("Unsupported provider precision."); return { priceMinor: int(Number(amount * 100n / divisor), 1_000_000_000), currency: currency(input.currency_code) }; }
function currency(value: unknown): string { if (typeof value !== "string" || !currencies.includes(value)) throw new Error("Unsupported provider currency."); return value; }
function url(value: unknown, hosts: string[], listingId?: string) { if (value === undefined || value === null) return null; const result = new URL(string(value, 2048)); if (result.protocol !== "https:" || result.username || result.password || !hosts.includes(result.hostname) || listingId && !result.pathname.includes("/listing/" + listingId)) throw new Error("Untrusted provider URL."); return result.origin + result.pathname; }
function parseListing(value: unknown, shopId: string): EtsyListingEvidence {
  const input = record(value), listingId = identifier(input.listing_id);
  if (identifier(input.shop_id) !== shopId) throw new Error("Wrong provider shop.");
  const state = string(input.state, 40); if (!["draft", "active", "inactive", "edit", "sold_out", "expired"].includes(state)) throw new Error("Invalid provider state.");
  if (typeof input.is_supply !== "boolean") throw new Error("Missing provider supply field.");
  return { listingId, shopId, state, type: input.type === "physical" ? "physical" : input.type === "download" ? "digital" : null, title: string(input.title, 200), description: string(input.description, 100_000, true), tags: strings(input.tags, 100, 2000), quantity: int(input.quantity, 1_000_000_000), ...money(input.price), taxonomyId: identifier(input.taxonomy_id), whoMade: string(input.who_made, 100), whenMade: string(input.when_made, 100), isSupply: input.is_supply, shippingProfileId: optionalId(input.shipping_profile_id), readinessStateId: optionalId(input.readiness_state_id), returnPolicyId: optionalId(input.return_policy_id), createdTimestamp: int(input.created_timestamp ?? input.creation_timestamp ?? input.original_creation_timestamp, 10_000_000_000, 1), url: url(input.url, ["www.etsy.com", "etsy.com"], listingId) };
}
function parseProperty(value: unknown): EtsyInventoryProperty {
  const input = record(value);
  return { propertyId: identifier(input.property_id), propertyName: string(input.property_name, 200), values: strings(input.values, 100, 1000), valueIds: ids(input.value_ids ?? []), scaleId: optionalId(input.scale_id) };
}
function parseInventory(value: unknown): EtsyInventoryEvidence {
  const input = record(value); if (!Array.isArray(input.products) || input.products.length > 10_000) throw new Error("Invalid provider inventory.");
  const products = input.products.filter((value) => record(value).is_deleted !== true).map((value) => {
    const product = record(value); if (!Array.isArray(product.offerings) || product.offerings.length > 100 || !Array.isArray(product.property_values) || product.property_values.length > 3) throw new Error("Invalid provider products.");
    return { productId: identifier(product.product_id), sku: string(product.sku, 256, true), properties: product.property_values.map(parseProperty), offerings: product.offerings.filter((value) => record(value).is_deleted !== true).map((value) => { const offering = record(value); if (typeof offering.is_enabled !== "boolean") throw new Error("Invalid provider offering."); return { offeringId: identifier(offering.offering_id), quantity: int(offering.quantity, 1_000_000_000), ...money(offering.price), enabled: offering.is_enabled, readinessStateId: optionalId(offering.readiness_state_id) }; }) };
  });
  if (new Set(products.map((product) => product.productId)).size !== products.length) throw new Error("Duplicate provider products.");
  return { products, priceOnProperty: ids(input.price_on_property ?? []), quantityOnProperty: ids(input.quantity_on_property ?? []), skuOnProperty: ids(input.sku_on_property ?? []), readinessStateOnProperty: ids(input.readiness_state_on_property ?? []) };
}
function parseImage(value: unknown, listingId: string): EtsyImageEvidence { const input = record(value); if (identifier(input.listing_id) !== listingId) throw new Error("Wrong provider listing image."); return { imageId: identifier(input.listing_image_id), listingId, rank: int(input.rank, 20, 1), altText: string(input.alt_text ?? "", 500, true), width: input.full_width === null || input.full_width === undefined ? null : int(input.full_width, 100_000, 1), height: input.full_height === null || input.full_height === undefined ? null : int(input.full_height, 100_000, 1), url: url(input.url_fullxfull, ["i.etsystatic.com"]) }; }
function retryAfter(response: Response) { const value = response.headers.get("retry-after"); if (!value) return null; const seconds = /^\d+$/u.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000); return Number.isSafeInteger(seconds) && seconds >= 0 ? Math.min(seconds, 86_400) : null; }
async function readJson(response: Response) { const reader = response.body?.getReader(); if (!reader) throw new Error("Missing provider body."); const chunks: Uint8Array[] = []; let length = 0; try { while (true) { const next = await reader.read(); if (next.done) break; length += next.value.byteLength; if (length > 16_777_216) { await reader.cancel(); throw new Error("Provider response exceeded the bounded size."); } chunks.push(next.value); } } finally { reader.releaseLock(); } return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))) as unknown; }
async function discard(response: Response) { try { await response.body?.cancel(); } catch { /* Private provider diagnostics are not retained. */ } }
function validateDraft(input: EtsyDraftListingInput, operation: string) {
  const checks: [string, () => unknown][] = [
    ["title", () => { const result = string(input.title, 140); if (/[^\p{L}\p{Nd}\p{P}\p{Sm}\p{Zs}™©®]/u.test(result) || ["%", ":", "&", "+"].some((part) => result.split(part).length > 2)) throw new Error(); }],
    ["description", () => string(input.description, 100_000)], ["tags", () => { const tags = strings(input.tags, 13, 20); if (tags.some((tag) => !tag.trim() || /[^\p{L}\p{Nd}\p{Zs}\-'™©®]/u.test(tag) || /^[-']/u.test(tag))) throw new Error(); }],
    ["quantity", () => int(input.quantity, 999, 1)], ["price", () => int(input.priceMinor, 1_000_000_000, 1)], ["currency", () => currency(input.currency)],
    ["taxonomyId", () => identifier(input.taxonomyId)], ["whoMade", () => { if (!(ETSY_WHO_MADE as readonly string[]).includes(input.whoMade)) throw new Error(); }], ["whenMade", () => { if (!(ETSY_WHEN_MADE as readonly string[]).includes(input.whenMade)) throw new Error(); }],
    ["isSupply", () => { if (typeof input.isSupply !== "boolean") throw new Error(); }], ["type", () => { if (input.type !== "physical") throw new Error(); }],
    ["shippingProfileId", () => identifier(input.shippingProfileId)], ["readinessStateId", () => identifier(input.readinessStateId)], ["returnPolicyId", () => { if (input.returnPolicyId !== null) identifier(input.returnPolicyId); }],
  ];
  for (const [field, check] of checks) try { check(); } catch { throw new EtsyPublishError("validation", operation, null, field); }
}
function draftForm(input: EtsyDraftListingInput) { const result = new URLSearchParams({ title: input.title, description: input.description, tags: input.tags.join(","), quantity: String(input.quantity), price: (input.priceMinor / 100).toFixed(2), taxonomy_id: input.taxonomyId, who_made: input.whoMade, when_made: input.whenMade, is_supply: String(input.isSupply), type: "physical", shipping_profile_id: input.shippingProfileId, readiness_state_id: input.readinessStateId, should_auto_renew: "false" }); if (input.returnPolicyId) result.set("return_policy_id", input.returnPolicyId); return result; }

/** Shared bounded, server-only transport; authentication stays in PP012. */
export function createEtsyListingRequester(configuration: EtsyConfiguration, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number; accessToken: string; externalShopId: string; beforeRequest?: () => Promise<void>; grantedScopes?: readonly string[] }) {
  const fetcher = options.fetch ?? globalThis.fetch, timeoutMs = options.timeoutMs ?? 20_000, accessToken = options.accessToken, shopId = identifier(options.externalShopId), hooks = { beforeRequest: options.beforeRequest }, grantedScopes = options.grantedScopes;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000 || typeof accessToken !== "string" || accessToken.length < 3 || accessToken.length > 16_384 || /[\u0000-\u0020\u007f]/u.test(accessToken)) throw new EtsyPublishError("permission", "session");
  return async function request<T>(operation: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, input: BodyInit | undefined, parse: (value: unknown) => T, contentType?: string, requiredScopes: readonly string[] = ETSY_PUBLISH_SCOPES, missing?: () => T): Promise<T> {
      assertEtsyConfigured(configuration); if (!requiredScopes.every((scope) => configuration.deployment.approvedScopes.includes(scope)) || grantedScopes && !requiredScopes.every((scope) => grantedScopes.includes(scope))) throw new EtsyPublishError("permission", operation);
      await hooks.beforeRequest?.(); const writing = method !== "GET", controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([(async () => {
          let response: Response;
          try { response = await fetcher(ETSY_API_ORIGIN + path, { method, headers: { "x-api-key": configuration.clientId + ":" + configuration.sharedSecret, Authorization: "Bearer " + accessToken, Accept: "application/json", ...(contentType ? { "Content-Type": contentType } : {}) }, ...(input === undefined ? {} : { body: input }), cache: "no-store", redirect: "error", signal: controller.signal }); }
          catch { throw new EtsyPublishError(writing ? "outcome_unknown" : "retryable", operation); }
          if (response.status === 401 || response.status === 403) { await discard(response); throw new EtsyPublishError("permission", operation); }
          if (response.status === 429) { const retry = retryAfter(response); await discard(response); throw new EtsyPublishError("retryable", operation, retry); }
          if (response.status === 408 || response.status >= 500) { const retry = retryAfter(response); await discard(response); throw new EtsyPublishError(writing ? "outcome_unknown" : "retryable", operation, retry); }
          if (response.status === 404 && missing) { await discard(response); return missing(); }
          if (!response.ok) { await discard(response); throw new EtsyPublishError("validation", operation); }
          let value: unknown;
          try { value = response.status === 204 ? null : await readJson(response); return parse(value); }
          catch {
            let remoteListingId: string | null = null;
            if (operation === "create_draft") try { const created = record(value); if (identifier(created.shop_id) === shopId) remoteListingId = identifier(created.listing_id); } catch { /* An unverifiable response cannot supply a remote identity. */ }
            throw new EtsyPublishError(writing ? "outcome_unknown" : "retryable", operation, null, null, remoteListingId);
          }
        })(), new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new EtsyPublishError(writing ? "outcome_unknown" : "retryable", operation)); }, timeoutMs); })]);
      } finally { if (timer) clearTimeout(timer); }
    }
}
export { parseListing as parseEtsyListingEvidence, parseInventory as parseEtsyInventoryEvidence };

export function createEtsyPublishProvider(configuration: EtsyConfiguration, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number; maximumListings?: number } = {}) {
  const fetcher = options.fetch ?? globalThis.fetch, timeoutMs = options.timeoutMs ?? 20_000, maximumListings = options.maximumListings ?? 20_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000 || !Number.isSafeInteger(maximumListings) || maximumListings < 1 || maximumListings > 100_000) throw new Error("Use bounded Etsy publishing request settings.");
  return { session(accessToken: string, context: EtsyPublishContext, hooks: { beforeRequest?: () => Promise<void> } = {}): EtsyPublishSession {
    const shopId = positiveId(context.externalShopId, "session", "shopId");
    if (typeof accessToken !== "string" || accessToken.length < 3 || accessToken.length > 16_384 || /[\u0000-\u0020\u007f]/u.test(accessToken)) throw new EtsyPublishError("permission", "session");
    const request = createEtsyListingRequester(configuration, { fetch: fetcher, timeoutMs, accessToken, externalShopId: shopId, beforeRequest: hooks.beforeRequest });
    const listingPath = (listingId: string) => `/v3/application/shops/${shopId}/listings/${positiveId(listingId, "listing", "listingId")}`;
    async function ownedDraft(listingId: string) { const listing = await session.getListing(listingId); if (listing.state !== "draft") throw new EtsyPublishError("validation", "draft_only", null, "state"); if (listing.type !== "physical") throw new EtsyPublishError("validation", "draft_only", null, "type"); return listing; }
    async function sameCurrency(expected: string) { try { currency(expected); } catch { throw new EtsyPublishError("validation", "currency", null, "currency"); } if ((await session.getShop()).currency !== expected) throw new EtsyPublishError("validation", "currency", null, "currency"); }
    const session: EtsyPublishSession = {
      context: { ...context },
      getShop() { return request("get_shop", "GET", `/v3/application/shops/${shopId}`, undefined, (value) => { const shop = record(value); if (identifier(shop.shop_id) !== shopId) throw new Error(); return { shopId, name: string(shop.shop_name, 200), currency: currency(shop.currency_code) }; }); },
      getTaxonomyProperties(taxonomyId) { const id = positiveId(taxonomyId, "taxonomy", "taxonomyId"); return request("taxonomy", "GET", `/v3/application/seller-taxonomy/nodes/${id}/properties`, undefined, (value) => { const response = record(value); if (!Array.isArray(response.results) || response.results.length > 1000 || int(response.count, 1000) !== response.results.length) throw new Error(); return response.results.map((value) => { const property = record(value); if (typeof property.is_required !== "boolean" || typeof property.supports_variations !== "boolean" || !Array.isArray(property.possible_values) || property.possible_values.length > 10_000 || !Array.isArray(property.scales) || property.scales.length > 1000) throw new Error(); return { propertyId: identifier(property.property_id), name: string(property.name, 200), required: property.is_required, supportsVariations: property.supports_variations, valueIds: property.possible_values.map((value) => identifier(record(value).value_id)), values: property.possible_values.map((value) => string(record(value).name, 1000)), scaleIds: property.scales.map((value) => identifier(record(value).scale_id)) }; }); }); },
      async createDraft(input) { validateDraft(input, "create_draft"); await sameCurrency(input.currency); return request("create_draft", "POST", `/v3/application/shops/${shopId}/listings?legacy=false`, draftForm(input).toString(), (value) => { const listing = parseListing(value, shopId); if (listing.state !== "draft" || listing.type !== "physical") throw new Error(); return listing; }, "application/x-www-form-urlencoded; charset=utf-8"); },
      async updateDraft(listingId, input) { validateDraft(input, "update_draft"); await ownedDraft(listingId); await sameCurrency(input.currency); return request("update_draft", "PATCH", listingPath(listingId) + "?legacy=false", draftForm(input).toString(), (value) => { const listing = parseListing(value, shopId); if (listing.listingId !== listingId || listing.state !== "draft") throw new Error(); return listing; }, "application/x-www-form-urlencoded; charset=utf-8"); },
      async setProperty(listingId, input) {
        const propertyId = positiveId(input.propertyId, "set_property", "propertyId"); let values: string[], valueIds: string[];
        try { values = strings(input.values, 100, 1000); valueIds = ids(input.valueIds ?? []); if (!values.length || values.some((value) => /[(),]/u.test(value)) || valueIds.length !== values.length) throw new Error(); } catch { throw new EtsyPublishError("validation", "set_property", null, "values"); }
        const body = new URLSearchParams({ values: values.join(","), value_ids: valueIds.join(",") }); if (input.scaleId) body.set("scale_id", positiveId(input.scaleId, "set_property", "scaleId")); await ownedDraft(listingId);
        await request("set_property", "PUT", listingPath(listingId) + "/properties/" + propertyId, body.toString(), (value) => { if (identifier(record(value).property_id) !== propertyId) throw new Error(); }, "application/x-www-form-urlencoded; charset=utf-8");
      },
      async getProperties(listingId) { await session.getListing(listingId); return request("get_properties", "GET", listingPath(listingId) + "/properties", undefined, (value) => { const response = record(value); if (!Array.isArray(response.results) || int(response.count, 1000) !== response.results.length) throw new Error(); return response.results.map((value) => { const property = parseProperty(value); return { propertyId: property.propertyId, values: property.values, valueIds: property.valueIds, scaleId: property.scaleId }; }); }); },
      async replaceInventory(listingId, input) {
        let body: Record<string, unknown>;
        try {
          currency(input.currency); if (!Array.isArray(input.products) || input.products.length < 1 || input.products.length > 400) throw new Error();
          const products = input.products.map((product) => { if (!Array.isArray(product.properties) || product.properties.length > 3 || !Array.isArray(product.offerings) || product.offerings.length !== 1) throw new Error(); return { sku: string(product.sku, 256), property_values: product.properties.map((property) => ({ property_id: numericId(property.propertyId), property_name: string(property.propertyName, 200), values: strings(property.values, 100, 1000), value_ids: ids(property.valueIds ?? []).map(numericId), ...(property.scaleId ? { scale_id: numericId(property.scaleId) } : {}) })), offerings: product.offerings.map((offering) => { if (typeof offering.enabled !== "boolean") throw new Error(); return { quantity: int(offering.quantity, 999), price: int(offering.priceMinor, 1_000_000_000, 1) / 100, is_enabled: offering.enabled, readiness_state_id: numericId(offering.readinessStateId) }; }) }; });
          if (new Set(products.map((product) => product.sku)).size !== products.length) throw new Error();
          const propertyIds = new Set(products.flatMap((product) => product.property_values.map((property) => property.property_id)));
          const axes = { price_on_property: ids(input.priceOnProperty, 3).map(numericId), quantity_on_property: ids(input.quantityOnProperty, 3).map(numericId), sku_on_property: ids(input.skuOnProperty, 3).map(numericId), readiness_state_on_property: ids(input.readinessStateOnProperty, 3).map(numericId) };
          if (Object.values(axes).some((axis) => axis.some((id) => !propertyIds.has(id)))) throw new Error();
          body = { products, ...axes };
        } catch { throw new EtsyPublishError("validation", "replace_inventory", null, "variants"); }
        await ownedDraft(listingId); await sameCurrency(input.currency);
        return request("replace_inventory", "PUT", `/v3/application/listings/${positiveId(listingId, "replace_inventory", "listingId")}/inventory?legacy=false&max_variations_supported=3`, JSON.stringify(body), parseInventory, "application/json");
      },
      async uploadImage(listingId, input) {
        let rank: number, altText: string; try { rank = int(input.rank, 20, 1); altText = string(input.altText, 500, true); } catch { throw new EtsyPublishError("validation", "upload_image", null, "media"); }
        const body = new FormData(); body.set("rank", String(rank)); body.set("alt_text", altText); body.set("overwrite", "true"); body.set("is_watermarked", "false");
        if ("existingImageId" in input) body.set("listing_image_id", positiveId(input.existingImageId, "upload_image", "imageId"));
        else {
          try { string(input.filename, 255); if (/[\r\n\u0000/\\]/u.test(input.filename) || !(input.bytes instanceof Uint8Array) || !input.bytes.byteLength || input.bytes.byteLength > 20 * 1024 * 1024 || input.contentType !== "image/png" && input.contentType !== "image/jpeg") throw new Error(); const bytes = Buffer.from(input.bytes); if (input.contentType === "image/png" ? !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) : !bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) throw new Error(); }
          catch { throw new EtsyPublishError("validation", "upload_image", null, "media"); }
          body.set("image", new Blob([Uint8Array.from(input.bytes)], { type: input.contentType }), input.filename);
        }
        await ownedDraft(listingId);
        return request("upload_image", "POST", listingPath(listingId) + "/images", body, (value) => { const image = parseImage(value, listingId); if (image.rank !== rank || image.altText !== altText) throw new Error(); return image; });
      },
      async deleteImage(listingId, imageId) { const id = positiveId(imageId, "delete_image", "imageId"); await ownedDraft(listingId); await request("delete_image", "DELETE", listingPath(listingId) + "/images/" + id, undefined, () => undefined); },
      async activate(listingId) { const current = await session.getListing(listingId); if (current.state === "active") return current; if (current.state !== "draft") throw new EtsyPublishError("validation", "activate", null, "state"); if (current.type !== "physical") throw new EtsyPublishError("validation", "activate", null, "type"); if (!(await session.getImages(listingId)).length) throw new EtsyPublishError("validation", "activate", null, "media"); return request("activate", "PATCH", listingPath(listingId) + "?legacy=false", new URLSearchParams({ state: "active", should_auto_renew: "false" }).toString(), (value) => { const listing = parseListing(value, shopId); if (listing.listingId !== listingId) throw new Error(); return listing; }, "application/x-www-form-urlencoded; charset=utf-8"); },
      getListing(listingId) { const id = positiveId(listingId, "get_listing", "listingId"); return request("get_listing", "GET", `/v3/application/listings/${id}?legacy=false`, undefined, (value) => { const listing = parseListing(value, shopId); if (listing.listingId !== id) throw new Error(); return listing; }); },
      async getInventory(listingId) { await session.getListing(listingId); return request("get_inventory", "GET", `/v3/application/listings/${positiveId(listingId, "get_inventory", "listingId")}/inventory?show_deleted=false&legacy=false`, undefined, parseInventory); },
      async getImages(listingId) { await session.getListing(listingId); return request("get_images", "GET", `/v3/application/listings/${positiveId(listingId, "get_images", "listingId")}/images`, undefined, (value) => { const response = record(value); if (!Array.isArray(response.results) || int(response.count, 20) !== response.results.length) throw new Error(); const images = response.results.map((value) => parseImage(value, listingId)); if (new Set(images.map((image) => image.imageId)).size !== images.length || new Set(images.map((image) => image.rank)).size !== images.length) throw new Error(); return images.sort((left, right) => left.rank - right.rank); }); },
      async findDraftCandidates(input) {
        validateDraft(input.expected, "reconcile"); let excluded: Set<string>, after: number;
        try { after = int(input.createdAfter, 10_000_000_000); excluded = new Set(ids(input.excludedListingIds, maximumListings)); } catch { throw new EtsyPublishError("validation", "reconcile", null, "baseline"); }
        let offset = 0, count: number | null = null; const seen = new Set<string>(), candidates: EtsyReconciliationEvidence["candidates"] = [];
        do {
          const page: { count: number; listings: EtsyListingEvidence[] } = await request("reconcile", "GET", `/v3/application/shops/${shopId}/listings?${new URLSearchParams({ state: "draft", limit: "100", offset: String(offset), sort_on: "created", sort_order: "asc", legacy: "false" })}`, undefined, (value) => { const response = record(value), total = int(response.count, maximumListings); if (!Array.isArray(response.results) || response.results.length > 100) throw new Error(); return { count: total, listings: response.results.map((value) => parseListing(value, shopId)) }; });
          if (count !== null && count !== page.count || offset + page.listings.length > page.count || !page.listings.length && offset < page.count) throw new EtsyPublishError("retryable", "reconcile"); count = page.count;
          for (const listing of page.listings) {
            if (seen.has(listing.listingId) || listing.state !== "draft") throw new EtsyPublishError("retryable", "reconcile"); seen.add(listing.listingId);
            if (excluded.has(listing.listingId) || listing.createdTimestamp < after) continue;
            const expected = input.expected;
            const fields: (keyof EtsyDraftListingInput)[] = ["title", "description", "tags", "quantity", "priceMinor", "currency", "taxonomyId", "whoMade", "whenMade", "isSupply", "shippingProfileId", "returnPolicyId", "type"];
            const mismatches = fields.filter((field) => JSON.stringify(listing[field as keyof EtsyListingEvidence]) !== JSON.stringify(expected[field]));
            // Draft readiness_state_id may legitimately be null in Etsy reads.
            if (listing.readinessStateId !== null && listing.readinessStateId !== expected.readinessStateId) mismatches.push("readinessStateId");
            candidates.push({ listing, exactContent: mismatches.length === 0, mismatches });
          }
          offset += page.listings.length;
        } while (offset < count);
        return { complete: true, candidates, automaticIdentityProven: false };
      },
    };
    return registerPilotProviderSession(session, { provider: "etsy", injectedTransport: options.fetch !== undefined, externalShopId: shopId });
  } };
}
export type EtsyPublishProvider = ReturnType<typeof createEtsyPublishProvider>;
