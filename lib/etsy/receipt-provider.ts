import "server-only";
import { registerPilotProviderSession } from "@/lib/pilot-runs/origin";

import { assertEtsyConfigured, ETSY_RECEIPT_SCOPES, type EtsyConfiguration } from "@/lib/etsy/config";
import type { EtsyPublishContext } from "@/lib/etsy/publish-provider";
import { ETSY_API_ORIGIN, EtsyProviderError } from "@/lib/etsy/provider";

export type EtsyReceiptContext = EtsyPublishContext & { etsyUserId: string };
/** Preserve the provider's exact rational money; never parse through floats. */
export type EtsyReceiptMoney = { amount: string; divisor: number; currency: string };
export type EtsyReceiptVariation = { propertyId: string | null; valueId: string | null; questionId: string | null; formattedName: string; formattedValue: string };
export type EtsyReceiptProductData = { propertyId: string; propertyName: string | null; scaleId: string | null; valueIds: string[]; values: string[] };
export type EtsyReceiptTransaction = {
  transactionId: string; receiptId: string; listingId: string | null; productId: string | null; sku: string | null; title: string | null;
  quantity: number; isDigital: boolean; createdTimestamp: number; paidTimestamp: number | null;
  price: EtsyReceiptMoney; shippingCost: EtsyReceiptMoney | null;
  variations: EtsyReceiptVariation[]; productData: EtsyReceiptProductData[];
};
export type EtsyReceiptRefund = { amount: EtsyReceiptMoney; createdTimestamp: number; status: string | null };
export type EtsyReceipt = {
  receiptId: string; shopId: string; sellerUserId: string; createdTimestamp: number; updatedTimestamp: number;
  status: string; isPaid: boolean; isShipped: boolean; countryIso: string | null;
  totals: { grandTotal: EtsyReceiptMoney | null; subtotal: EtsyReceiptMoney | null; totalPrice: EtsyReceiptMoney | null; shipping: EtsyReceiptMoney | null; tax: EtsyReceiptMoney | null; vat: EtsyReceiptMoney | null; discount: EtsyReceiptMoney | null; giftWrap: EtsyReceiptMoney | null };
  refunds: EtsyReceiptRefund[]; transactions: EtsyReceiptTransaction[];
};
export type EtsyReceiptWindow = { minLastModified: number; maxLastModified: number; offset: number; limit?: number };
export type EtsyReceiptPageEntry = Pick<EtsyReceipt, "receiptId" | "shopId" | "sellerUserId" | "createdTimestamp" | "updatedTimestamp" | "status" | "isPaid">;
export type EtsyReceiptPage = { receipts: EtsyReceiptPageEntry[]; count: number; nextOffset: number | null };
export interface EtsyReceiptSession {
  context: EtsyReceiptContext;
  /** Intentionally unfiltered: retain canceled/refunded previously paid orders. */
  listReceipts(window: EtsyReceiptWindow): Promise<EtsyReceiptPage>;
  getReceipt(receiptId: string): Promise<EtsyReceipt | null>;
}
export type EtsyReceiptProvider = { session(accessToken: string, context: EtsyReceiptContext, hooks?: { beforeRequest?: () => Promise<void>; grantedScopes?: readonly string[] }): EtsyReceiptSession };
export const ETSY_RECEIPT_SOURCES = [
  "https://developers.etsy.com/documentation/reference/#operation/getShopReceipts",
  "https://developers.etsy.com/documentation/reference/#operation/getShopReceipt",
  "https://developers.etsy.com/documentation/reference/#operation/getShopReceiptTransactionsByReceipt",
  "https://developers.etsy.com/documentation/essentials/definitions/",
  "https://developers.etsy.com/documentation/essentials/rate-limits/",
  "https://developers.etsy.com/documentation/essentials/oauth2/",
  "https://www.etsy.com/openapi/generated/oas/3.0.0.json",
] as const;

function invalid(): never { throw new EtsyProviderError("invalid_response"); }
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) invalid(); return value as Record<string, unknown>; }
function integer(value: unknown, maximum = Number.MAX_SAFE_INTEGER, minimum = 0): number { const parsed = typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value; if (typeof parsed !== "number" || !Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) invalid(); return parsed; }
function id(value: unknown): string { const parsed = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value; if (typeof parsed !== "string" || !/^[1-9]\d{0,18}$/u.test(parsed) || BigInt(parsed) > 9_223_372_036_854_775_807n) invalid(); return parsed; }
function optionalId(value: unknown): string | null { return value === undefined || value === null || value === "" || value === 0 || value === "0" ? null : id(value); }
function variationId(value: unknown): string | null { if (value === undefined || value === null) return null; const parsed = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value; if (typeof parsed !== "string" || !/^-?\d{1,19}$/u.test(parsed) || BigInt(parsed) < -9_223_372_036_854_775_808n || BigInt(parsed) > 9_223_372_036_854_775_807n) invalid(); return parsed; }
function text(value: unknown, max: number, blank = false): string { if (typeof value !== "string" || value.length > max || !blank && !value.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) invalid(); return value; }
function boolean(value: unknown): boolean { if (typeof value !== "boolean") invalid(); return value; }
function timestamp(value: unknown): number { return integer(value, 10_000_000_000, 946_684_800); }
function optionalTimestamp(value: unknown): number | null { return value === undefined || value === null || value === 0 || value === "0" ? null : timestamp(value); }
function money(value: unknown): EtsyReceiptMoney { const raw = object(value), amount = typeof raw.amount === "number" && Number.isSafeInteger(raw.amount) ? String(raw.amount) : raw.amount; if (typeof amount !== "string" || !/^-?\d{1,19}$/u.test(amount) || BigInt(amount) < -9_223_372_036_854_775_808n || BigInt(amount) > 9_223_372_036_854_775_807n || typeof raw.currency_code !== "string" || !/^[A-Z]{3}$/u.test(raw.currency_code)) invalid(); return { amount, divisor: integer(raw.divisor, 1_000_000_000, 1), currency: raw.currency_code }; }
function optionalMoney(value: unknown) { return value === undefined || value === null ? null : money(value); }
function values(value: unknown, maximum: number): unknown[] { if (!Array.isArray(value) || value.length > maximum) invalid(); return value; }
/** Etsy's migration guide retains property 54 for personalization, including
 * legacy answers without question IDs. Ordinary variations may carry sentinel
 * question IDs; those do not turn Size/Frame data into private buyer wording. */
export function isEtsyPersonalisationVariation(value: Record<string, unknown>): boolean {
  return String(value.property_id) === "54" || /^[1-9]\d{0,18}$/u.test(String(value.question_id));
}
function header(value: unknown, context: EtsyReceiptContext): EtsyReceiptPageEntry {
  const raw = object(value), sellerUserId = id(raw.seller_user_id), createdTimestamp = timestamp(raw.created_timestamp ?? raw.create_timestamp), updatedTimestamp = timestamp(raw.updated_timestamp ?? raw.update_timestamp);
  if (sellerUserId !== context.etsyUserId || updatedTimestamp < createdTimestamp || raw.shop_id !== undefined && id(raw.shop_id) !== context.externalShopId) invalid();
  return { receiptId: id(raw.receipt_id), shopId: context.externalShopId, sellerUserId, createdTimestamp, updatedTimestamp, status: text(raw.status, 80).trim().toLowerCase(), isPaid: boolean(raw.is_paid) };
}
function transaction(value: unknown, context: EtsyReceiptContext, receiptId: string): EtsyReceiptTransaction {
  const raw = object(value); if (id(raw.receipt_id) !== receiptId || raw.seller_user_id !== undefined && id(raw.seller_user_id) !== context.etsyUserId) invalid();
  const sku = raw.sku === undefined || raw.sku === null || raw.sku === "" ? null : text(raw.sku, 256, true);
  return {
    transactionId: id(raw.transaction_id), receiptId, listingId: optionalId(raw.listing_id), productId: optionalId(raw.product_id), sku, title: raw.title === null || raw.title === undefined ? null : text(raw.title, 2000, true), quantity: integer(raw.quantity, 1_000_000_000), isDigital: boolean(raw.is_digital), createdTimestamp: timestamp(raw.created_timestamp ?? raw.create_timestamp), paidTimestamp: optionalTimestamp(raw.paid_timestamp), price: money(raw.price), shippingCost: optionalMoney(raw.shipping_cost),
    // Explicit buyer personalization belongs only to PP032's private sidecar.
    variations: values(raw.variations ?? [], 100).filter((value) => !isEtsyPersonalisationVariation(object(value))).map((value) => { const option = object(value); return { propertyId: variationId(option.property_id), valueId: variationId(option.value_id), questionId: variationId(option.question_id), formattedName: text(option.formatted_name, 1000, true), formattedValue: text(option.formatted_value, 4000, true) }; }),
    productData: values(raw.product_data ?? [], 100).filter((value) => String(object(value).property_id) !== "54").map((value) => { const property = object(value); return { propertyId: id(property.property_id), propertyName: property.property_name === null || property.property_name === undefined ? null : text(property.property_name, 1000, true), scaleId: optionalId(property.scale_id), valueIds: values(property.value_ids ?? [], 100).map(id), values: values(property.values, 100).map((value) => text(value, 4000, true)) }; }),
  };
}
/** Node's source-aware JSON reviver retains integer lexemes before conversion
 * can round int64 identifiers. Older runtimes fail closed instead of guessing. */
export function parseEtsyReceiptJson(value: string): unknown {
  try { return JSON.parse(value, (_key: string, parsed: unknown, context?: { source?: string }) => { if (typeof parsed === "number" && !Number.isFinite(parsed)) invalid(); if (typeof parsed === "number" && Number.isInteger(parsed) && !Number.isSafeInteger(parsed)) { if (context?.source && /^-?\d+$/u.test(context.source)) return context.source; invalid(); } return parsed; }) as unknown; }
  catch { return invalid(); }
}
function retryAfter(response: Response): number | null {
  const value = response.headers.get("retry-after"); if (!value) return null;
  const now = Date.now(), numeric = /^\d+$/u.test(value), seconds = numeric ? Number(value) : Math.ceil((Date.parse(value) - now) / 1000);
  // A valid provider delay must never be shortened. An unrepresentable deadline
  // needs attention rather than falling back to a shorter automatic retry.
  if (numeric && !Number.isSafeInteger(seconds) || Number.isSafeInteger(seconds) && seconds >= 0 && !Number.isFinite(new Date(now + seconds * 1000).getTime())) invalid();
  return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : null;
}
async function discard(response: Response) { try { await response.body?.cancel(); } catch { /* Provider diagnostics and buyer details are never retained in errors. */ } }

/** Shared bounded GET transport. Sensitive order-detail parsing stays in its
 * separate opt-in provider; PP031 never receives that private DTO. */
export function createEtsyReceiptRequest(configuration: EtsyConfiguration, accessToken: string, hooks: { beforeRequest?: () => Promise<void>; grantedScopes?: readonly string[] }, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number; maximumResponseBytes?: number } = {}) {
  const fetcher = options.fetch ?? globalThis.fetch, timeoutMs = options.timeoutMs ?? 20_000, maximumResponseBytes = options.maximumResponseBytes ?? 16_777_216;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000 || !Number.isSafeInteger(maximumResponseBytes) || maximumResponseBytes < 100 || maximumResponseBytes > 134_217_728) throw new Error("Use bounded Etsy receipt request settings.");
    async function request(path: string, missing = false): Promise<unknown> {
      assertEtsyConfigured(configuration);
      if (!ETSY_RECEIPT_SCOPES.every((scope) => configuration.deployment.approvedScopes.includes(scope) && hooks.grantedScopes?.includes(scope))) throw new EtsyProviderError("forbidden");
      await hooks.beforeRequest?.(); const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
      try { return await Promise.race([(async () => {
        let response: Response; try { response = await fetcher(ETSY_API_ORIGIN + path, { method: "GET", headers: { "x-api-key": configuration.clientId + ":" + configuration.sharedSecret, Authorization: "Bearer " + accessToken, Accept: "application/json" }, cache: "no-store", redirect: "error", signal: controller.signal }); } catch { throw new EtsyProviderError("transient"); }
        if (missing && response.status === 404) { await discard(response); return null; }
        if (response.status === 401 || response.status === 403) { await discard(response); throw new EtsyProviderError(response.status === 401 ? "unauthorized" : "forbidden"); }
        if (response.status === 429 || response.status === 408 || response.status >= 500) { await discard(response); const retry = retryAfter(response); throw new EtsyProviderError("transient", retry); }
        if (!response.ok) { await discard(response); invalid(); }
        const reader = response.body?.getReader(); if (!reader) invalid(); const chunks: Uint8Array[] = []; let length = 0;
        try { while (true) { const next = await reader.read(); if (next.done) break; length += next.value.byteLength; if (length > maximumResponseBytes) { await reader.cancel(); invalid(); } chunks.push(next.value); } }
        catch (error) { if (error instanceof EtsyProviderError) throw error; throw new EtsyProviderError("transient"); } finally { reader.releaseLock(); }
        return parseEtsyReceiptJson(new TextDecoder().decode(Buffer.concat(chunks)));
      })(), new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new EtsyProviderError("transient")); }, timeoutMs); })]); } finally { if (timer) clearTimeout(timer); }
    }
  return request;
}

export function createEtsyReceiptProvider(configuration: EtsyConfiguration, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number; maximumTransactions?: number; maximumResponseBytes?: number } = {}): EtsyReceiptProvider {
  const timeoutMs = options.timeoutMs ?? 20_000, maximumTransactions = options.maximumTransactions ?? 10_000, maximumResponseBytes = options.maximumResponseBytes ?? 16_777_216;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000 || !Number.isSafeInteger(maximumTransactions) || maximumTransactions < 1 || maximumTransactions > 100_000 || !Number.isSafeInteger(maximumResponseBytes) || maximumResponseBytes < 100 || maximumResponseBytes > 134_217_728) throw new Error("Use bounded Etsy receipt request settings.");
  return { session(accessToken, supplied, hooks = {}): EtsyReceiptSession {
    const context = { ...supplied, externalShopId: id(supplied.externalShopId), etsyUserId: id(supplied.etsyUserId) };
    if (typeof accessToken !== "string" || accessToken.length < 3 || accessToken.length > 16_384 || /[\u0000-\u0020\u007f]/u.test(accessToken) || accessToken.split(".", 1)[0] !== context.etsyUserId) throw new EtsyProviderError("forbidden");
    const request = createEtsyReceiptRequest(configuration, accessToken, hooks, options);
    const receiptPath = (receiptId: string) => `/v3/application/shops/${context.externalShopId}/receipts/${id(receiptId)}`;
    const session: EtsyReceiptSession = {
      context,
      async listReceipts(window) {
        const minimum = timestamp(window.minLastModified), maximum = timestamp(window.maxLastModified), offset = integer(window.offset), limit = integer(window.limit ?? 100, 100, 1);
        if (minimum > maximum || offset > 10_000_000) invalid();
        const query = new URLSearchParams({ min_last_modified: String(minimum), max_last_modified: String(maximum), sort_on: "updated", sort_order: "asc", limit: String(limit), offset: String(offset), legacy: "false" });
        const raw = object(await request(`/v3/application/shops/${context.externalShopId}/receipts?${query}`)), count = integer(raw.count, 10_000_000), receipts = values(raw.results, limit).map((value) => header(value, context));
        if (offset + receipts.length > count || !receipts.length && offset < count || new Set(receipts.map((row) => row.receiptId)).size !== receipts.length || receipts.some((row) => row.updatedTimestamp < minimum || row.updatedTimestamp > maximum) || receipts.some((row, index) => index > 0 && row.updatedTimestamp < receipts[index - 1].updatedTimestamp)) invalid();
        return { receipts, count, nextOffset: offset + receipts.length < count ? offset + receipts.length : null };
      },
      async getReceipt(receiptId) {
        const rawValue = await request(receiptPath(receiptId) + "?legacy=false", true); if (rawValue === null) return null;
        const raw = object(rawValue), retained = header(raw, context); if (retained.receiptId !== receiptId) invalid();
        // This endpoint documents no limit/offset. Require its complete declared
        // count; never invent pagination or silently trust a shortened list.
        const lineResponse = object(await request(receiptPath(receiptId) + "/transactions?legacy=false")), lines = values(lineResponse.results, maximumTransactions), count = integer(lineResponse.count, maximumTransactions);
        if (count !== lines.length || !count && retained.isPaid && !["canceled", "fully refunded", "partially refunded"].includes(retained.status)) invalid();
        const transactions = lines.map((value) => transaction(value, context, receiptId));
        if (new Set(transactions.map((line) => line.transactionId)).size !== transactions.length) invalid();
        if (count && raw.transactions !== undefined) { const embedded = values(raw.transactions, maximumTransactions).map((value) => transaction(value, context, receiptId)); for (const line of embedded) if (!transactions.some((current) => JSON.stringify(current) === JSON.stringify(line))) invalid(); }
        const countryIso = raw.country_iso === undefined || raw.country_iso === null || raw.country_iso === "" ? null : text(raw.country_iso, 2); if (countryIso !== null && !/^[A-Z]{2}$/u.test(countryIso)) invalid();
        return { ...retained, isShipped: boolean(raw.is_shipped), countryIso, totals: { grandTotal: optionalMoney(raw.grandtotal), subtotal: optionalMoney(raw.subtotal), totalPrice: optionalMoney(raw.total_price), shipping: optionalMoney(raw.total_shipping_cost), tax: optionalMoney(raw.total_tax_cost), vat: optionalMoney(raw.total_vat_cost), discount: optionalMoney(raw.discount_amt), giftWrap: optionalMoney(raw.gift_wrap_price) }, refunds: values(raw.refunds ?? [], maximumTransactions).map((value) => { const refund = object(value); return { amount: money(refund.amount), createdTimestamp: timestamp(refund.created_timestamp), status: refund.status === null || refund.status === undefined ? null : text(refund.status, 80).trim().toLowerCase() }; }), transactions };
      },
    };
    return registerPilotProviderSession(session, { provider: "etsy", injectedTransport: options.fetch !== undefined, externalShopId: context.externalShopId });
  } };
}

