import "server-only";
import { registerPilotProviderSession } from "@/lib/pilot-runs/origin";

import { assertEtsyConfigured, etsyShipmentEndpointApproval, ETSY_SHIPMENT_SCOPES, type EtsyConfiguration } from "./config";
import { EtsyProviderError, ETSY_API_ORIGIN } from "./provider";
import { EtsyPublishError } from "./publish-provider";
import { parseEtsyReceiptJson, type EtsyReceiptContext } from "./receipt-provider";

/** Current official references checked 2026-12-03. The endpoint has separate
 * app approval, marks the whole receipt shipped and emails the buyer for every
 * successful call. Neither an idempotency key nor line/quantity scope is
 * documented. Unknown writes must be reconciled by reading the exact receipt. */
export const ETSY_SHIPMENT_SOURCES = [
  "https://developers.etsy.com/documentation/tutorials/fulfillment/",
  "https://developers.etsy.com/documentation/reference/#operation/createReceiptShipment",
  "https://developers.etsy.com/documentation/reference/#operation/getShopReceipt",
  "https://www.etsy.com/openapi/generated/oas/3.0.0.json",
] as const;
export const ETSY_SHIPMENT_CAPABILITIES = { scope: "whole_receipt", splitQuantities: false, buyerNotification: "each_successful_post", idempotencyKey: false, confirmsDelivery: false } as const;
export type EtsyReceiptShipmentEvidence = {
  receiptId: string; shopId: string; sellerUserId: string; status: string;
  isPaid: boolean; isShipped: boolean; updatedTimestamp: number;
  shipments: { shipmentId: string; notificationTimestamp: number | null; carrier: string; tracking: string }[];
  transactions: { transactionId: string; quantity: number; isDigital: boolean; shippedTimestamp: number | null }[];
};
export type EtsyShipmentInput = { carrier: string; tracking: string };
export type EtsyShipmentSession = {
  context: EtsyReceiptContext;
  getReceiptShipmentEvidence(receiptId: string): Promise<EtsyReceiptShipmentEvidence | null>;
  createShipment(receiptId: string, input: EtsyShipmentInput, hooks?: { beforeSend?: () => Promise<void> }): Promise<EtsyReceiptShipmentEvidence>;
};
export type EtsyShipmentReadSession = Pick<EtsyShipmentSession, "context" | "getReceiptShipmentEvidence">;
export type EtsyShipmentProvider = { session(accessToken: string, context: EtsyReceiptContext, hooks?: { beforeRequest?: () => Promise<void>; grantedScopes?: readonly string[] }): EtsyShipmentSession };
export class EtsyShipmentError extends EtsyPublishError {
  constructor(kind: "validation" | "permission" | "retryable" | "outcome_unknown", operation: string, retryAfterSeconds: number | null = null) {
    super(kind, operation, retryAfterSeconds); this.name = "EtsyShipmentError";
    this.message = kind === "outcome_unknown" ? "Etsy may have recorded this shipment and notified the buyer. Read the saved receipt and tracking before considering any further action; do not send it again blindly." : kind === "permission" ? "This app or shop has not authorised Etsy shipment notifications. Check endpoint approval and explicit order-write consent." : kind === "validation" ? "The exact receipt or carrier and tracking information cannot be represented safely. Review the saved dispatch evidence." : "Etsy could not confirm the current receipt shipment evidence. Retry the read after its retry period.";
  }
}
function invalid(): never { throw new EtsyProviderError("invalid_response"); }
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) invalid(); return value as Record<string, unknown>; }
function id(value: unknown): string { const result = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value; if (typeof result !== "string" || !/^[1-9]\d{0,18}$/u.test(result) || BigInt(result) > 9_223_372_036_854_775_807n) invalid(); return result; }
function text(value: unknown, maximum: number): string { if (typeof value !== "string" || !value.trim() || value.length > maximum || /[\u0000-\u001f\u007f]/u.test(value)) invalid(); return value; }
function boolean(value: unknown): boolean { if (typeof value !== "boolean") invalid(); return value; }
function integer(value: unknown, maximum = 1_000_000_000): number { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > maximum) invalid(); return value; }
function optionalTimestamp(value: unknown): number | null { if (value === undefined || value === null || value === 0) return null; return integer(value, 10_000_000_000); }
function list(value: unknown, maximum: number): unknown[] { if (!Array.isArray(value) || value.length > maximum) invalid(); return value; }
function canonical(value: string) { return value.trim().toLowerCase().replace(/[^a-z0-9]/gu, ""); }
// These exact identifiers are listed in Etsy's fulfillment carrier table. Do
// not guess a service from an ambiguous brand or silently substitute `other`.
const carriers: Record<string, string> = { royalmail: "royal-mail", dpd: "dpd", dpduk: "dpd-uk", ups: "ups", usps: "usps", fedex: "fedex", dhlexpress: "dhl", dhl: "dhl", australiapost: "australia-post", canadapost: "canada-post", parcelforce: "parcel-force", parcelforceworldwide: "parcel-force", other: "other" };
export function normalizeEtsyShipmentCarrier(value: string): string | null { return typeof value === "string" ? carriers[canonical(value)] ?? null : null; }
export function validateEtsyShipmentInput(value: unknown): EtsyShipmentInput {
  try { const raw = object(value); if (Object.keys(raw).some((key) => !["carrier", "tracking"].includes(key))) throw new Error(); const carrier = normalizeEtsyShipmentCarrier(text(raw.carrier, 150)), tracking = text(raw.tracking, 150); if (!carrier || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(tracking)) throw new Error(); return { carrier, tracking }; }
  catch { throw new EtsyShipmentError("validation", "create_shipment"); }
}
function retryAfter(response: Response) { const value = response.headers.get("retry-after"); if (!value) return null; const numeric = /^\d+$/u.test(value), at = Date.now(), seconds = numeric ? Number(value) : Math.ceil((Date.parse(value) - at) / 1000); if (numeric && !Number.isSafeInteger(seconds) || Number.isSafeInteger(seconds) && seconds >= 0 && !Number.isFinite(new Date(at + seconds * 1000).getTime())) invalid(); return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : null; }
async function discard(response: Response) { try { await response.body?.cancel(); } catch { /* Discard private provider diagnostics. */ } }
async function json(response: Response, maximum: number): Promise<unknown> {
  const reader = response.body?.getReader(); if (!reader) invalid(); const chunks: Uint8Array[] = []; let length = 0;
  try { while (true) { const item = await reader.read(); if (item.done) break; length += item.value.byteLength; if (length > maximum) { await reader.cancel(); invalid(); } chunks.push(item.value); } }
  finally { reader.releaseLock(); }
  try { return parseEtsyReceiptJson(new TextDecoder().decode(Buffer.concat(chunks))); } catch { return invalid(); }
}

export function createEtsyShipmentProvider(configuration: EtsyConfiguration, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number; maximumResponseBytes?: number; maximumTransactions?: number } = {}): EtsyShipmentProvider {
  const fetcher = options.fetch ?? globalThis.fetch, timeoutMs = options.timeoutMs ?? 20_000, maximum = options.maximumResponseBytes ?? 16_777_216, maximumTransactions = options.maximumTransactions ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000 || !Number.isSafeInteger(maximum) || maximum < 100 || maximum > 134_217_728 || !Number.isSafeInteger(maximumTransactions) || maximumTransactions < 1 || maximumTransactions > 100_000) throw new Error("Use bounded Etsy shipment request settings.");
  return { session(accessToken, supplied, hooks = {}) {
    const context = Object.freeze({ ...supplied, externalShopId: id(supplied.externalShopId), etsyUserId: id(supplied.etsyUserId) });
    if (typeof accessToken !== "string" || accessToken.length < 3 || accessToken.length > 16_384 || /[\u0000-\u0020\u007f]/u.test(accessToken) || accessToken.split(".", 1)[0] !== context.etsyUserId) throw new EtsyProviderError("forbidden");
    async function request(method: "GET" | "POST", path: string, input?: EtsyShipmentInput, beforeSend?: () => Promise<void>): Promise<unknown | null> {
      assertEtsyConfigured(configuration);
      const required = method === "POST" ? ETSY_SHIPMENT_SCOPES : ["shops_r", "transactions_r"];
      if (!required.every((scope) => configuration.deployment.approvedScopes.includes(scope) && hooks.grantedScopes?.includes(scope)) || method === "POST" && !etsyShipmentEndpointApproval(configuration).approved) throw new EtsyShipmentError("permission", "shipment");
      await hooks.beforeRequest?.();
      // Distinct from the read/session guard: this durable send fence executes
      // once, after current credential authority and immediately before POST.
      if (method === "POST") await beforeSend?.();
      const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
      try { return await Promise.race([(async () => {
        let response: Response;
        try { response = await fetcher(ETSY_API_ORIGIN + path, { method, headers: { "x-api-key": configuration.clientId + ":" + configuration.sharedSecret, Authorization: "Bearer " + accessToken, Accept: "application/json", ...(input ? { "Content-Type": "application/json" } : {}) }, ...(input ? { body: JSON.stringify({ tracking_code: input.tracking, carrier_name: input.carrier, send_bcc: false }) } : {}), cache: "no-store", redirect: "error", signal: controller.signal }); }
        catch { throw method === "POST" ? new EtsyShipmentError("outcome_unknown", "create_shipment") : new EtsyProviderError("transient"); }
        if (response.status === 401) { await discard(response); throw new EtsyProviderError("unauthorized"); }
        if (response.status === 403) { await discard(response); throw new EtsyShipmentError("permission", "shipment"); }
        if (method === "GET" && response.status === 404) { await discard(response); return null; }
        if (response.status === 429) { await discard(response); throw new EtsyShipmentError("retryable", "shipment", retryAfter(response)); }
        if (method === "POST" && response.status !== 200) { await discard(response); throw new EtsyShipmentError(response.status >= 500 || response.status === 408 ? "outcome_unknown" : "validation", "create_shipment"); }
        if (method === "GET" && response.status !== 200) { await discard(response); throw new EtsyProviderError(response.status >= 500 || response.status === 408 ? "transient" : "invalid_response", retryAfter(response)); }
        try { return await json(response, maximum); } catch { throw method === "POST" ? new EtsyShipmentError("outcome_unknown", "create_shipment") : new EtsyProviderError("invalid_response"); }
      })(), new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(method === "POST" ? new EtsyShipmentError("outcome_unknown", "create_shipment") : new EtsyProviderError("transient")); }, timeoutMs); })]); }
      finally { if (timer) clearTimeout(timer); controller.abort(); }
    }
    const path = (receiptId: string) => `/v3/application/shops/${context.externalShopId}/receipts/${id(receiptId)}`;
    async function parse(value: unknown, receiptId: string): Promise<EtsyReceiptShipmentEvidence> {
      const raw = object(value);
      if (id(raw.receipt_id) !== receiptId || id(raw.seller_user_id) !== context.etsyUserId || raw.shop_id !== undefined && id(raw.shop_id) !== context.externalShopId) invalid();
      const shipments = list(raw.shipments, 1000).map((value) => { const item = object(value); return { shipmentId: id(item.receipt_shipping_id), notificationTimestamp: optionalTimestamp(item.shipment_notification_timestamp), carrier: text(item.carrier_name, 150), tracking: text(item.tracking_code, 150) }; });
      if (new Set(shipments.map((item) => item.shipmentId)).size !== shipments.length) invalid();
      // Etsy documents no per-shipment transaction/quantity scope. Read the
      // complete transaction endpoint separately; never infer parcel coverage.
      const response = object(await request("GET", path(receiptId) + "/transactions?legacy=false")), lines = list(response.results, maximumTransactions);
      if (typeof response.count !== "number" || !Number.isSafeInteger(response.count) || response.count !== lines.length) invalid();
      const transactions = lines.map((value) => { const item = object(value); if (id(item.receipt_id) !== receiptId || item.seller_user_id !== undefined && id(item.seller_user_id) !== context.etsyUserId) invalid(); return { transactionId: id(item.transaction_id), quantity: integer(item.quantity), isDigital: boolean(item.is_digital), shippedTimestamp: optionalTimestamp(item.shipped_timestamp) }; });
      if (new Set(transactions.map((item) => item.transactionId)).size !== transactions.length) invalid();
      return { receiptId, shopId: context.externalShopId, sellerUserId: context.etsyUserId, status: text(raw.status, 100), isPaid: boolean(raw.is_paid), isShipped: boolean(raw.is_shipped), updatedTimestamp: integer(raw.updated_timestamp ?? raw.update_timestamp, 10_000_000_000), shipments, transactions };
    }
    const session: EtsyShipmentSession = {
      context,
      async getReceiptShipmentEvidence(receiptId) { const selected = id(receiptId), raw = await request("GET", path(selected) + "?legacy=false"); return raw === null ? null : parse(raw, selected); },
      async createShipment(receiptId, value, writeHooks = {}) {
        let selected: string; try { selected = id(receiptId); } catch { throw new EtsyShipmentError("validation", "create_shipment"); }
        const input = validateEtsyShipmentInput(value), raw = await request("POST", path(selected) + "/tracking?legacy=false", input, writeHooks.beforeSend);
        try { const receipt = await parse(raw, selected); if (!receipt.isShipped || !receipt.shipments.some((shipment) => shipment.tracking === input.tracking && normalizeEtsyShipmentCarrier(shipment.carrier) === input.carrier)) throw new Error(); return receipt; }
        catch { throw new EtsyShipmentError("outcome_unknown", "create_shipment"); }
      },
    };
    return registerPilotProviderSession(session, { provider: "etsy", injectedTransport: options.fetch !== undefined, externalShopId: context.externalShopId });
  } };
}
