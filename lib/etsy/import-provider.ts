import "server-only";

import { assertEtsyConfigured, type EtsyConfiguration } from "@/lib/etsy/config";
import { ETSY_API_ORIGIN, EtsyProviderError } from "@/lib/etsy/provider";

export const ETSY_IMPORT_STATES = ["active", "inactive", "sold_out", "draft", "expired"] as const;
export type EtsyImportVariation = { variationId: string; sku: string | null; properties: { name: string; value: string }[] };
export type EtsyImportListing = { listingId: string; title: string; state: typeof ETSY_IMPORT_STATES[number]; type: "physical" | "digital" | null; description?: string; tags?: string[]; url?: string; thumbnailUrl?: string; inventoryAvailable: boolean; variations: EtsyImportVariation[] };
export type EtsyImportReadProgress = { phase: "listings" | "inventory"; fetched: number; checked: number; total: number | null };
export type EtsyImportReadResult = { shopId: string; shopName: string; externalShopId: string; externalShopName: string; generation: number; connectionId: string; listings: EtsyImportListing[] };
export class EtsyImportLimitError extends EtsyProviderError {
  constructor() { super("invalid_response"); this.name = "EtsyImportLimitError"; this.message = "This Etsy import exceeded its safe listing or response-size limit. No partial snapshot was returned; contact the workspace owner to arrange a smaller import."; }
}
export const ETSY_IMPORT_SOURCES = [
  "https://developers.etsy.com/documentation/reference/#operation/getListingsByShop",
  "https://developers.etsy.com/documentation/reference/#operation/getListingInventory",
  "https://developers.etsy.com/documentation/essentials/authentication/",
  "https://developers.etsy.com/documentation/essentials/urlsyntax/",
] as const;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new EtsyProviderError("invalid_response");
  return value as Record<string, unknown>;
}
function id(value: unknown): string {
  const result = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof result !== "string" || !/^[1-9]\d{0,18}$/u.test(result) || BigInt(result) > 9_223_372_036_854_775_807n) throw new EtsyProviderError("invalid_response");
  return result;
}
function text(value: unknown, maximum: number, blank = false): string {
  if (typeof value !== "string" || (!blank && !value.trim()) || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) throw new EtsyProviderError("invalid_response");
  return value;
}
function publicUrl(value: unknown, listingId: string, image = false): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return;
    if (image ? !url.hostname.endsWith(".etsystatic.com") : !["www.etsy.com", "etsy.com"].includes(url.hostname) || !(url.pathname === `/listing/${listingId}` || url.pathname.startsWith(`/listing/${listingId}/`))) return;
    return url.href;
  } catch { return; }
}
function after(response: Response): number | null {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const seconds = /^\d+$/u.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isSafeInteger(seconds) && seconds >= 0 ? Math.min(seconds, 86_400) : null;
}
async function body(response: Response, budget: { bytes: number }): Promise<unknown> {
  const reader = response.body?.getReader(); if (!reader) throw new EtsyProviderError("invalid_response");
  const chunks: Uint8Array[] = []; let bytes = 0;
  try {
    while (true) { const next = await reader.read(); if (next.done) break; bytes += next.value.byteLength; budget.bytes += next.value.byteLength; if (bytes > 16_777_216 || budget.bytes > 134_217_728) { await reader.cancel(); throw new EtsyImportLimitError(); } chunks.push(next.value); }
  } catch (error) { if (error instanceof EtsyProviderError) throw error; throw new EtsyProviderError("transient"); }
  finally { reader.releaseLock(); }
  try { return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))) as unknown; } catch { throw new EtsyProviderError("invalid_response"); }
}
async function discard(response: Response) { try { await response.body?.cancel(); } catch { /* Provider diagnostics are never propagated. */ } }

/** Only authenticated GETs are exposed. All pages complete before a snapshot is returned. */
export function createEtsyImportProvider(configuration: EtsyConfiguration, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number; pageSize?: number; maximumListings?: number } = {}) {
  const fetcher = options.fetch ?? globalThis.fetch, timeoutMs = options.timeoutMs ?? 10_000, pageSize = options.pageSize ?? 100, maximumListings = options.maximumListings ?? 20_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(maximumListings) || maximumListings < 1 || maximumListings > 100_000) throw new Error("Use bounded Etsy read settings.");
  return {
    async read(accessToken: string, externalShopId: string, hooks: { beforeRequest?: () => Promise<void>; onProgress?: (progress: EtsyImportReadProgress) => Promise<void> } = {}): Promise<EtsyImportListing[]> {
      assertEtsyConfigured(configuration);
      if (!configuration.deployment.approvedScopes.includes("listings_r")) throw new EtsyProviderError("forbidden");
      const shopId = id(externalShopId);
      const budget = { bytes: 0 };
      if (typeof accessToken !== "string" || accessToken.length < 3 || accessToken.length > 16_384 || /[\u0000-\u0020\u007f]/u.test(accessToken)) throw new EtsyProviderError("invalid_response");
      async function request(path: string, allowMissingInventory = false): Promise<Record<string, unknown> | null> {
        await hooks.beforeRequest?.();
        const abort = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          return await Promise.race([
            (async () => {
              let response: Response;
              try { response = await fetcher(ETSY_API_ORIGIN + path, { method: "GET", headers: { "x-api-key": configuration.clientId + ":" + configuration.sharedSecret, Authorization: "Bearer " + accessToken, Accept: "application/json" }, cache: "no-store", redirect: "error", signal: abort.signal }); }
              catch { throw new EtsyProviderError("transient"); }
              if (response.status === 429 || response.status === 408 || response.status >= 500) { const retry = after(response); await discard(response); throw new EtsyProviderError("transient", retry); }
              if (response.status === 401) { await discard(response); throw new EtsyProviderError("unauthorized"); }
              if (response.status === 403) { await discard(response); throw new EtsyProviderError("forbidden"); }
              if (response.status === 404 && allowMissingInventory) { await discard(response); return null; }
              if (!response.ok) { await discard(response); throw new EtsyProviderError("invalid_response"); }
              return object(await body(response, budget));
            })(),
            new Promise<never>((_, reject) => { timer = setTimeout(() => { abort.abort(); reject(new EtsyProviderError("transient")); }, timeoutMs); }),
          ]);
        } finally { if (timer) clearTimeout(timer); }
      }
      const listings: EtsyImportListing[] = [], seen = new Set<string>();
      await hooks.onProgress?.({ phase: "listings", fetched: 0, checked: 0, total: null });
      for (const state of ETSY_IMPORT_STATES) {
        let offset = 0, total: number | null = null;
        do {
          const page = await request(`/v3/application/shops/${shopId}/listings?${new URLSearchParams({ state, limit: String(pageSize), offset: String(offset), sort_on: "created", sort_order: "asc", includes: "Images", legacy: "false" })}`);
          if (!page || typeof page.count !== "number" || !Number.isSafeInteger(page.count) || page.count < 0 || !Array.isArray(page.results) || page.results.length > pageSize) throw new EtsyProviderError("invalid_response");
          if (page.count > maximumListings || listings.length + page.results.length > maximumListings) throw new EtsyImportLimitError();
          if (total !== null && total !== page.count) throw new EtsyProviderError("transient");
          total = page.count;
          if (offset + page.results.length > total || !page.results.length && offset < total) throw new EtsyProviderError("invalid_response");
          for (const raw of page.results) {
            const entry = object(raw), listingId = id(entry.listing_id);
            if (id(entry.shop_id) !== shopId) throw new EtsyProviderError("invalid_response");
            if (entry.state !== state || seen.has(listingId)) throw new EtsyProviderError("transient");
            seen.add(listingId);
            const listing: EtsyImportListing = { listingId, title: text(entry.title, 200), state, type: entry.type === "physical" ? "physical" : entry.type === "download" ? "digital" : null, inventoryAvailable: false, variations: [] };
            if (entry.description !== undefined) listing.description = text(entry.description, 100_000, true);
            if (entry.tags !== undefined) { if (!Array.isArray(entry.tags) || entry.tags.length > 100) throw new EtsyProviderError("invalid_response"); listing.tags = entry.tags.map((tag) => text(tag, 2000, true)); }
            const url = publicUrl(entry.url, listingId);
            if (url) listing.url = url;
            if (Array.isArray(entry.images)) {
              for (const image of entry.images) {
                if (!image || typeof image !== "object" || Array.isArray(image)) continue;
                const source = image as Record<string, unknown>;
                const thumbnail = publicUrl(source.url_170x135 ?? source.url_75x75 ?? source.url_570xN, listingId, true);
                if (thumbnail) { listing.thumbnailUrl = thumbnail; break; }
              }
            }
            listings.push(listing);
          }
          offset += page.results.length;
          await hooks.onProgress?.({ phase: "listings", fetched: listings.length, checked: 0, total: null });
        } while (offset < total);
      }
      // getListingInventory has no pagination parameters. Its products array is
      // the complete inventory; product_id (not offering_id) is the variation ID.
      let checked = 0;
      await hooks.onProgress?.({ phase: "inventory", fetched: listings.length, checked, total: listings.length });
      for (const listing of listings) {
        const inventory = await request(`/v3/application/listings/${listing.listingId}/inventory?show_deleted=false&legacy=false`, true);
        checked += 1;
        if (!inventory || inventory.products === null) { await hooks.onProgress?.({ phase: "inventory", fetched: listings.length, checked, total: listings.length }); continue; }
        if (!Array.isArray(inventory.products) || inventory.products.length > 10_000) throw new EtsyProviderError("invalid_response");
        const products = new Set<string>();
        for (const raw of inventory.products) {
          const entry = object(raw);
          if (entry.is_deleted !== undefined && typeof entry.is_deleted !== "boolean") throw new EtsyProviderError("invalid_response");
          if (entry.is_deleted === true) continue;
          const variationId = id(entry.product_id);
          if (products.has(variationId)) throw new EtsyProviderError("invalid_response"); products.add(variationId);
          const sku = entry.sku === null || entry.sku === undefined ? null : text(entry.sku, 256, true);
          const properties: EtsyImportVariation["properties"] = [];
          if (entry.property_values !== undefined) {
            if (!Array.isArray(entry.property_values) || entry.property_values.length > 20) throw new EtsyProviderError("invalid_response");
            for (const value of entry.property_values) { const property = object(value); if (!Array.isArray(property.values) || property.values.length > 100) throw new EtsyProviderError("invalid_response"); properties.push({ name: text(property.property_name, 200), value: property.values.map((item) => text(item, 1000, true)).join(" / ") }); }
          }
          listing.variations.push({ variationId, sku: sku?.trim() ? sku : null, properties });
        }
        listing.inventoryAvailable = listing.variations.length > 0;
        await hooks.onProgress?.({ phase: "inventory", fetched: listings.length, checked, total: listings.length });
      }
      return listings;
    },
  };
}
export type EtsyImportProvider = ReturnType<typeof createEtsyImportProvider>;
