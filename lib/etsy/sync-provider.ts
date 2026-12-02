import "server-only";

import { createHash } from "node:crypto";
import { ETSY_IMPORT_SCOPES, ETSY_PUBLISH_SCOPES, type EtsyConfiguration } from "@/lib/etsy/config";
import { createEtsyListingRequester, parseEtsyInventoryEvidence, parseEtsyListingEvidence, EtsyPublishError, type EtsyInventoryEvidence, type EtsyListingEvidence, type EtsyPublishContext } from "@/lib/etsy/publish-provider";

export type EtsySyncSnapshot = { listing: EtsyListingEvidence; inventory: EtsyInventoryEvidence; inventoryAvailable: boolean };
export type EtsySyncCopyField = "title" | "description" | "tags";
export type EtsySyncCopyPatch = { field: EtsySyncCopyField; expected: string | string[]; value: string | string[] };
export type EtsySyncVariantPatch = { productId: string; offeringId: string; sku: string; field: "priceMinor" | "quantity"; expected: number; value: number; currency: string };
export type EtsySyncConflictReason = "missing_listing" | "missing_variant" | "variant_unavailable" | "multiple_offerings" | "identity_mismatch" | "remote_changed" | "unsupported_inventory" | "shared_inventory_field" | "unselected_field_changed";
const conflictMessages: Record<EtsySyncConflictReason, string> = {
  missing_listing: "The linked Etsy listing is no longer available. Review its saved identity before applying changes.",
  missing_variant: "The exact Etsy product or offering no longer exists. Review its saved mapping before changing this field.",
  variant_unavailable: "The exact Etsy offering is disabled or unavailable. Resolve it on Etsy before changing this field.",
  multiple_offerings: "This inventory contains multiple offerings that this update cannot safely identify. Review the listing on Etsy.",
  identity_mismatch: "The saved Etsy product, offering or SKU identity changed. Review the exact mapping before continuing.",
  remote_changed: "Etsy changed this field after it was reviewed. Fetch the current value and resolve the conflict before writing.",
  unsupported_inventory: "The current Etsy inventory contains data this update cannot preserve exactly. No inventory write was made.",
  shared_inventory_field: "Etsy shares this field across other variants. Updating only the selected variant would change or conflict with unselected variants.",
  unselected_field_changed: "Etsy's readback differs in an unselected field or identity. Stop this update and review the retained remote evidence.",
};
export class EtsySyncConflictError extends EtsyPublishError {
  constructor(readonly reason: EtsySyncConflictReason, field: string | null = null) { super("validation", "sync_conflict", null, field); this.name = "EtsySyncConflictError"; this.message = conflictMessages[reason]; }
}
/** Only existing listing copy and exact offering price/stock can be changed. */
export interface EtsySyncSession {
  context: EtsyPublishContext;
  read(listingId: string): Promise<EtsySyncSnapshot>;
  patchCopy(listingId: string, patch: EtsySyncCopyPatch): Promise<EtsySyncSnapshot>;
  patchVariant(listingId: string, patch: EtsySyncVariantPatch): Promise<EtsySyncSnapshot>;
}

export const ETSY_SYNC_SOURCES = [
  "https://developers.etsy.com/documentation/reference/#operation/updateListing",
  "https://developers.etsy.com/documentation/reference/#operation/getListingInventory",
  "https://developers.etsy.com/documentation/reference/#operation/updateListingInventory",
  "https://developers.etsy.com/documentation/tutorials/migration/",
  "https://developers.etsy.com/documentation/tutorials/listings/",
  "https://developers.etsy.com/documentation/tutorials/third-variation/",
] as const;
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid provider shape."); return value as Record<string, unknown>; }
function id(value: unknown): string { const result = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value; if (typeof result !== "string" || !/^[1-9]\d{0,18}$/u.test(result) || BigInt(result) > 9_223_372_036_854_775_807n) throw new EtsySyncConflictError("identity_mismatch"); return result; }
function numeric(value: unknown): number { const result = Number(id(value)); if (!Number.isSafeInteger(result)) throw new EtsySyncConflictError("unsupported_inventory"); return result; }
function canonical(value: unknown): unknown { if (Array.isArray(value)) return value.map(canonical); if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) => [key, canonical(value)])); return value; }
function fingerprint(value: unknown) { return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex"); }
function equal(left: unknown, right: unknown) { return fingerprint(left) === fingerprint(right); }
function copyValue(snapshot: EtsySyncSnapshot, field: EtsySyncCopyField) { return field === "tags" ? [...snapshot.listing.tags].sort() : snapshot.listing[field]; }
function desiredCopy(patch: EtsySyncCopyPatch) { return patch.field === "tags" ? [...patch.value as string[]].sort() : patch.value; }
function validateCopy(patch: EtsySyncCopyPatch) {
  try {
    if (!patch || Object.keys(patch).some((key) => !["field", "expected", "value"].includes(key)) || !["title", "description", "tags"].includes(patch.field)) throw new Error();
    if (patch.field === "tags") {
      for (const values of [patch.expected, patch.value]) if (!Array.isArray(values) || values.length > 13 || values.some((value) => typeof value !== "string" || !value.trim() || [...value].length > 20 || /[^\p{L}\p{Nd}\p{Zs}\-'™©®]/u.test(value) || /^[-']/u.test(value))) throw new Error();
    } else {
      for (const value of [patch.expected, patch.value]) if (typeof value !== "string" || value.length > 100_000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) throw new Error();
      if (typeof patch.value !== "string" || !patch.value.trim()) throw new Error();
      if (patch.field === "title" && ([...patch.value].length > 140 || /[^\p{L}\p{Nd}\p{P}\p{Sm}\p{Zs}™©®]/u.test(patch.value) || ["%", ":", "&", "+"].some((value) => (patch.value as string).split(value).length > 2))) throw new Error();
    }
  } catch { throw new EtsyPublishError("validation", "sync_copy", null, patch?.field ?? "copy"); }
}
function variant(snapshot: EtsySyncSnapshot, patch: EtsySyncVariantPatch) {
  const product = snapshot.inventory.products.find((product) => product.productId === patch.productId);
  if (!snapshot.inventoryAvailable || !product) throw new EtsySyncConflictError("missing_variant", patch.field);
  if (product.sku !== patch.sku) throw new EtsySyncConflictError("identity_mismatch", patch.field);
  if (product.offerings.length !== 1) throw new EtsySyncConflictError("multiple_offerings", patch.field);
  const offering = product.offerings.find((offering) => offering.offeringId === patch.offeringId);
  if (!offering) throw new EtsySyncConflictError("missing_variant", patch.field);
  if (!offering.enabled) throw new EtsySyncConflictError("variant_unavailable", patch.field);
  if (offering.currency !== patch.currency || snapshot.listing.currency !== patch.currency) throw new EtsySyncConflictError("identity_mismatch", "currency");
  return { product, offering };
}
function inventoryFingerprint(inventory: EtsyInventoryEvidence) {
  return fingerprint({ ...inventory, products: inventory.products.map((product) => ({ ...product, properties: product.properties.map((property) => ({ ...property, valueIds: [...property.valueIds ?? []].sort(), values: [...property.values].sort(), scaleId: property.scaleId ?? null })).sort((left, right) => left.propertyId.localeCompare(right.propertyId)), offerings: [...product.offerings].sort((left, right) => left.offeringId.localeCompare(right.offeringId)) })).sort((left, right) => left.productId.localeCompare(right.productId)), priceOnProperty: [...inventory.priceOnProperty].sort(), quantityOnProperty: [...inventory.quantityOnProperty].sort(), skuOnProperty: [...inventory.skuOnProperty].sort(), readinessStateOnProperty: [...inventory.readinessStateOnProperty].sort() });
}
function keys(value: Record<string, unknown>, allowed: string[]) { if (Object.keys(value).some((key) => !allowed.includes(key))) throw new EtsySyncConflictError("unsupported_inventory"); }
function inventoryBody(raw: Record<string, unknown>, snapshot: EtsySyncSnapshot, patch: EtsySyncVariantPatch) {
  keys(raw, ["products", "price_on_property", "quantity_on_property", "sku_on_property", "readiness_state_on_property", "listing"]);
  if (!Array.isArray(raw.products)) throw new EtsySyncConflictError("unsupported_inventory");
  if (snapshot.inventory.products.some((product) => product.offerings.length !== 1)) throw new EtsySyncConflictError("multiple_offerings", patch.field);
  const body: Record<string, unknown> = {};
  for (const axis of ["price_on_property", "quantity_on_property", "sku_on_property", "readiness_state_on_property"]) {
    if (raw[axis] === undefined) continue;
    if (raw[axis] === null && axis === "readiness_state_on_property") { body[axis] = null; continue; }
    if (!Array.isArray(raw[axis])) throw new EtsySyncConflictError("unsupported_inventory"); body[axis] = raw[axis].map(numeric);
  }
  body.products = raw.products.flatMap((value) => {
    const product = object(value); keys(product, ["product_id", "sku", "is_deleted", "property_values", "offerings"]);
    if (product.is_deleted === true) return []; if (product.is_deleted !== undefined && typeof product.is_deleted !== "boolean") throw new EtsySyncConflictError("unsupported_inventory");
    if (!Array.isArray(product.property_values) || !Array.isArray(product.offerings)) throw new EtsySyncConflictError("unsupported_inventory");
    const productId = id(product.product_id);
    return [{ sku: product.sku, property_values: product.property_values.map((value) => {
      const property = object(value); keys(property, ["property_id", "property_name", "value_ids", "values", "scale_id", "scale_name", "value_pairs"]);
      const retained: Record<string, unknown> = { property_id: numeric(property.property_id), property_name: property.property_name, values: property.values };
      if (property.value_ids !== undefined) { if (!Array.isArray(property.value_ids)) throw new EtsySyncConflictError("unsupported_inventory"); retained.value_ids = property.value_ids.map(numeric); }
      if (property.scale_id !== undefined) retained.scale_id = property.scale_id === null ? null : numeric(property.scale_id);
      return retained;
    }), offerings: product.offerings.flatMap((value) => {
      const offering = object(value); keys(offering, ["offering_id", "quantity", "price", "is_enabled", "is_deleted", "readiness_state_id"]);
      if (offering.is_deleted === true) return []; if (offering.is_deleted !== undefined && typeof offering.is_deleted !== "boolean") throw new EtsySyncConflictError("unsupported_inventory");
      const offeringId = id(offering.offering_id), observed = snapshot.inventory.products.find((candidate) => candidate.productId === productId)?.offerings.find((candidate) => candidate.offeringId === offeringId);
      if (!observed || observed.readinessStateId === null) throw new EtsySyncConflictError("unsupported_inventory");
      const changed = productId === patch.productId && offeringId === patch.offeringId;
      return [{ quantity: changed && patch.field === "quantity" ? patch.value : observed.quantity, price: (changed && patch.field === "priceMinor" ? patch.value : observed.priceMinor) / 100, is_enabled: observed.enabled, readiness_state_id: numeric(observed.readinessStateId) }];
    }) }];
  });
  const expected = structuredClone(snapshot.inventory), selected = expected.products.find((product) => product.productId === patch.productId)!.offerings.find((offering) => offering.offeringId === patch.offeringId)!;
  selected[patch.field] = patch.value;
  const axes = patch.field === "priceMinor" ? expected.priceOnProperty : expected.quantityOnProperty;
  const shared = new Map<string, number>();
  for (const product of expected.products) {
    const group = fingerprint(axes.map((axis) => ({ id: axis, values: product.properties.find((property) => property.propertyId === axis)?.values ?? [] })));
    for (const offering of product.offerings) { const previous = shared.get(group), amount = offering[patch.field]; if (previous !== undefined && previous !== amount) throw new EtsySyncConflictError("shared_inventory_field", patch.field); shared.set(group, amount); }
  }
  return { body, expected };
}

export function createEtsySyncProvider(configuration: EtsyConfiguration, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number } = {}) {
  return { session(accessToken: string, context: EtsyPublishContext, hooks: { beforeRequest?: () => Promise<void>; grantedScopes?: readonly string[] } = {}): EtsySyncSession {
    const shopId = id(context.externalShopId), request = createEtsyListingRequester(configuration, { ...options, accessToken, externalShopId: shopId, beforeRequest: hooks.beforeRequest, grantedScopes: hooks.grantedScopes ?? ETSY_IMPORT_SCOPES });
    async function readRaw(listingId: string) {
      const listing = await request("sync_read_listing", "GET", `/v3/application/listings/${id(listingId)}?legacy=false`, undefined, (value) => { const listing = parseEtsyListingEvidence(value, shopId); if (listing.listingId !== listingId) throw new Error("Wrong listing identity."); return listing; }, undefined, ETSY_IMPORT_SCOPES, () => { throw new EtsySyncConflictError("missing_listing"); });
      const raw = await request("sync_read_inventory", "GET", `/v3/application/listings/${id(listingId)}/inventory?show_deleted=false&legacy=false`, undefined, (value) => object(value), undefined, ETSY_IMPORT_SCOPES, () => null);
      const inventoryAvailable = raw !== null && raw.products !== null;
      const inventory = inventoryAvailable ? parseEtsyInventoryEvidence(raw) : { products: [], priceOnProperty: [], quantityOnProperty: [], skuOnProperty: [], readinessStateOnProperty: [] };
      return { snapshot: { listing, inventory, inventoryAvailable } satisfies EtsySyncSnapshot, raw };
    }
    async function existing(listingId: string) { const current = await readRaw(listingId); if (current.snapshot.listing.state === "draft") throw new EtsyPublishError("validation", "sync_existing", null, "state"); return current; }
    const session: EtsySyncSession = {
      context: { ...context },
      async read(listingId) { return (await readRaw(listingId)).snapshot; },
      async patchCopy(listingId, patch) {
        validateCopy(patch); const { snapshot: before } = await existing(listingId), desired = desiredCopy(patch), expected = patch.field === "tags" ? [...patch.expected as string[]].sort() : patch.expected;
        if (equal(copyValue(before, patch.field), desired)) return before;
        if (!equal(copyValue(before, patch.field), expected)) throw new EtsySyncConflictError("remote_changed", patch.field);
        const body = new URLSearchParams({ [patch.field]: patch.field === "tags" ? (patch.value as string[]).join(",") : patch.value as string }); let uncertain: EtsyPublishError | null = null;
        try { await request("sync_copy", "PATCH", `/v3/application/shops/${shopId}/listings/${id(listingId)}?legacy=false`, body.toString(), (value) => object(value), "application/x-www-form-urlencoded; charset=utf-8", ETSY_PUBLISH_SCOPES); }
        catch (error) { if (!(error instanceof EtsyPublishError) || error.kind !== "outcome_unknown") throw error; uncertain = error; }
        let after: EtsySyncSnapshot;
        try { after = (await readRaw(listingId)).snapshot; } catch { throw uncertain ?? new EtsyPublishError("outcome_unknown", "sync_copy"); }
        if (!equal(copyValue(after, patch.field), desired)) throw uncertain ?? new EtsySyncConflictError("remote_changed", patch.field);
        return after;
      },
      async patchVariant(listingId, patch) {
        try { if (!patch || Object.keys(patch).some((key) => !["productId", "offeringId", "sku", "field", "expected", "value", "currency"].includes(key)) || !["priceMinor", "quantity"].includes(patch.field) || typeof patch.sku !== "string" || !patch.sku.trim() || !["GBP", "EUR", "USD", "CAD", "AUD"].includes(patch.currency) || !Number.isSafeInteger(patch.expected) || patch.expected < 0 || !Number.isSafeInteger(patch.value) || patch.value < (patch.field === "priceMinor" ? 1 : 0) || patch.value > (patch.field === "priceMinor" ? 1_000_000_000 : 999)) throw new Error(); id(patch.productId); id(patch.offeringId); }
        catch { throw new EtsyPublishError("validation", "sync_variant", null, patch?.field ?? "variant"); }
        const { snapshot: before, raw } = await existing(listingId), selected = variant(before, patch);
        if (selected.offering[patch.field] === patch.value) return before;
        if (selected.offering[patch.field] !== patch.expected) throw new EtsySyncConflictError("remote_changed", patch.field);
        if (!raw) throw new EtsySyncConflictError("missing_variant", patch.field);
        const { body, expected } = inventoryBody(raw, before, patch); let uncertain: EtsyPublishError | null = null;
        try { await request("sync_variant", "PUT", `/v3/application/listings/${id(listingId)}/inventory?legacy=false&max_variations_supported=3`, JSON.stringify(body), (value) => object(value), "application/json", ETSY_PUBLISH_SCOPES); }
        catch (error) { if (!(error instanceof EtsyPublishError) || error.kind !== "outcome_unknown") throw error; uncertain = error; }
        let after: EtsySyncSnapshot;
        try { after = (await readRaw(listingId)).snapshot; } catch { throw uncertain ?? new EtsyPublishError("outcome_unknown", "sync_variant"); }
        let observed: ReturnType<typeof variant>;
        try { observed = variant(after, patch); }
        catch (error) { if (error instanceof EtsySyncConflictError) throw new EtsySyncConflictError(error.reason === "variant_unavailable" ? "unselected_field_changed" : "identity_mismatch", patch.field); throw error; }
        if (observed.offering[patch.field] !== patch.value) throw uncertain ?? new EtsySyncConflictError("remote_changed", patch.field);
        if (inventoryFingerprint(after.inventory) !== inventoryFingerprint(expected)) throw new EtsySyncConflictError("unselected_field_changed", patch.field);
        return after;
      },
    };
    return session;
  } };
}
export type EtsySyncProvider = ReturnType<typeof createEtsySyncProvider>;
