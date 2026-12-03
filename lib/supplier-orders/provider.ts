import "server-only";
import { registerPilotProviderSession } from "@/lib/pilot-runs/origin";

import { assertPrintShrimpApiKey, PRINTSHRIMP_API_ORIGIN } from "@/lib/supplier-connections/provider";

/** Official supplier references checked 2026-12-03. No live request is made by
 * this module until its explicitly scoped session methods are called. */
export const PRINTSHRIMP_ORDER_SOURCES = [
  "https://printshrimp.com/blogs/ai-agents/api-reference",
  "https://printshrimp.com/blogs/ai-agents/limits-and-errors",
  "https://printshrimp.com/blogs/ai-agents/get-access",
] as const;
export const PRINTSHRIMP_ORDER_DOCUMENTATION_VERSION = "2026-10-19";
export const PRINTSHRIMP_CREATE_ORDER_URL = PRINTSHRIMP_API_ORIGIN + "/functions/v1/api-create-order";
export const PRINTSHRIMP_GET_ORDER_URL = PRINTSHRIMP_API_ORIGIN + "/functions/v1/api-get-order";
export const PRINTSHRIMP_ORDER_FILE_MAX_BYTES = 50_000_000;
export const PRINTSHRIMP_ORDER_MAX_PRINTS = 50;
export const PRINTSHRIMP_ORDER_SIZES = ["A5", "A4", "A3", "A2", "A1", "A0", "5x7", "6x8", "8x10", "8.5x11", "11x14", "11x17", "12x18", "16x20", "16x24", "18x24", "20x30", "24x32", "24x36", "28x40", "30x40", "30x40cm", "50x70cm", "10x10", "12x12", "14x14", "16x16", "18x18", "20x20", "12x16", "20x28"] as const;

export type PrintShrimpOrderProduct = {
  size: string;
  type: "Print" | "Frame" | "FineArt";
  paper_type?: "Matte" | "Satin" | "Gloss";
  variant?: "Black" | "White" | "Oak";
} & ({ image: { artwork_url: string }; sku?: never } | { sku: string; image?: never });
export type PrintShrimpOrderPayload = {
  external_order_number: string;
  customerInfo: { name: string; address1: string; address2?: string; city: string; state?: string; zip: string; country: string; shipping: "standard" | "tracking upgrade" | "priority" };
  products: PrintShrimpOrderProduct[];
  gift_message?: string;
};
export type PrintShrimpRemoteOrder = {
  orderId: string;
  externalReference: string;
  status: "Pending" | "Paid" | "In Production" | "Shipped" | "Cancelled" | "Reshipping";
  payment: "paid" | "unpaid" | "unknown";
  createdAt: string | null;
  sourceStatus: string;
  tracking: { number: string; carrier: string } | null;
  dispatch: "confirmed" | "not_confirmed" | "unknown";
  deliveredAt: null;
  parcelScope: "order_only";
  items: { id: string; sku: string | null; size: string; type: string; paperType: string | null; variant: string | null; fulfillable: boolean | null; reasonCode: string | null }[];
};
export type PrintShrimpOrderErrorKind = "unauthorized" | "forbidden" | "rate_limited" | "rejected" | "already_exists" | "transient" | "invalid_response" | "outcome_unknown";
const messages: Record<PrintShrimpOrderErrorKind, string> = {
  unauthorized: "PrintShrimp rejected the saved credential. Ask the owner to reconnect the supplier account.",
  forbidden: "PrintShrimp did not permit this operation. Confirm the supplier account's API permissions.",
  rate_limited: "PrintShrimp's rate limit was reached. Wait before checking the same order reference again.",
  rejected: "PrintShrimp rejected the order. Review the recorded specifications, address and source file before resolving it.",
  already_exists: "PrintShrimp already has this external reference. Read that exact order instead of creating another.",
  transient: "PrintShrimp could not complete this read. Retry the same reference later.",
  invalid_response: "PrintShrimp returned an order result that could not be verified. Reconcile the saved reference.",
  outcome_unknown: "The supplier may have received this order. Look up the saved reference; do not create it again blindly.",
};
export class PrintShrimpOrderError extends Error {
  constructor(readonly kind: PrintShrimpOrderErrorKind, readonly retryAfterSeconds: number | null = null) { super(messages[kind]); this.name = "PrintShrimpOrderError"; }
}

function invalid(): never { throw new PrintShrimpOrderError("invalid_response"); }
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) invalid(); return value as Record<string, unknown>; }
function safeText(value: unknown, maximum: number): string { if (typeof value !== "string" || !value.trim() || value.length > maximum || /[\u0000-\u001f\u007f]/u.test(value)) invalid(); return value; }
function nullableText(value: unknown, maximum: number) { return value === undefined || value === null || value === "" ? null : safeText(value, maximum); }
function identifier(value: unknown): string { const result = safeText(value, 160); if (!/^[A-Za-z0-9_-]+$/u.test(result)) invalid(); return result; }
function fields(value: unknown, allowed: readonly string[]) { const row = object(value); if (Object.keys(row).some((name) => !allowed.includes(name))) throw new PrintShrimpOrderError("rejected"); return row; }
function inputText(value: unknown, maximum: number): string { try { return safeText(value, maximum); } catch { throw new PrintShrimpOrderError("rejected"); } }
function artworkUrl(value: unknown): string { const result = inputText(value, 2048); let url: URL; try { url = new URL(result); } catch { throw new PrintShrimpOrderError("rejected"); } if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new PrintShrimpOrderError("rejected"); return result; }
function normalizeLabel(value: string) { return value.trim().toLowerCase().replace(/[-_]+/gu, " ").replace(/\s+/gu, " "); }

/** The local catalogue may spell the documented matte paper as "Matt". Other
 * unsupported supplier terms are held rather than guessed or silently changed. */
export function normalizePrintShrimpSpecification(terms: { size: string; frame: string; finish: string | null }): Pick<PrintShrimpOrderProduct, "size" | "type" | "paper_type" | "variant"> {
  let size = terms.size.trim().replace(/\s+/gu, "").replace(/[×*]/gu, "x");
  if (/^a[0-5]$/iu.test(size)) size = size.toUpperCase();
  size = size.replace(/(?:inches|inch|in|")$/iu, "");
  if (!(PRINTSHRIMP_ORDER_SIZES as readonly string[]).includes(size)) throw new PrintShrimpOrderError("rejected");
  const frame = normalizeLabel(terms.frame), finish = normalizeLabel(terms.finish ?? "");
  if (["oak", "light oak", "black", "white"].includes(frame)) {
    if (!["matt", "matte"].includes(finish) || ["A0", "6x8", "28x40", "30x40"].includes(size)) throw new PrintShrimpOrderError("rejected");
    return { size, type: "Frame", variant: frame.includes("oak") ? "Oak" : frame === "black" ? "Black" : "White" };
  }
  if (!["unframed", "none", "no frame"].includes(frame)) throw new PrintShrimpOrderError("rejected");
  if (["fine art", "fineart"].includes(finish)) return { size, type: "FineArt" };
  const paper = ["matte", "matt"].includes(finish) ? "Matte" : finish === "satin" ? "Satin" : finish === "gloss" ? "Gloss" : null;
  if (!paper) throw new PrintShrimpOrderError("rejected");
  return { size, type: "Print", paper_type: paper };
}

export function validatePrintShrimpAddress(value: unknown): PrintShrimpOrderPayload["customerInfo"] {
  const raw = fields(value, ["name", "address1", "address2", "city", "state", "zip", "country", "shipping"]);
  const country = inputText(raw.country, 2), city = inputText(raw.city, 60), zip = inputText(raw.zip, 20), shipping = raw.shipping ?? "standard";
  if (!/^[A-Z]{2}$/u.test(country) || ["UK", "JE", "GG", "IM"].includes(country) || /\d/u.test(city) || country === "GB" && (zip.includes("-") || !/[A-Za-z]/u.test(zip)) || country === "US" && !/^\d+$/u.test(zip) || !["standard", "tracking upgrade", "priority"].includes(String(shipping)) || country !== "GB" && shipping !== "standard") throw new PrintShrimpOrderError("rejected");
  const customerInfo: PrintShrimpOrderPayload["customerInfo"] = { name: inputText(raw.name, 60), address1: inputText(raw.address1, 60), city, zip, country, shipping: shipping as PrintShrimpOrderPayload["customerInfo"]["shipping"] };
  if (raw.address2 !== undefined && raw.address2 !== null && raw.address2 !== "") customerInfo.address2 = inputText(raw.address2, 60);
  if (raw.state !== undefined && raw.state !== null && raw.state !== "") customerInfo.state = inputText(raw.state, 60);
  if (["US", "CA", "AU"].includes(country) && !customerInfo.state) throw new PrintShrimpOrderError("rejected");
  return customerInfo;
}

export function validatePrintShrimpOrderPayload(value: unknown): PrintShrimpOrderPayload {
  const input = fields(value, ["external_order_number", "customerInfo", "products", "gift_message"]), reference = inputText(input.external_order_number, 100), customerInfo = validatePrintShrimpAddress(input.customerInfo), { country, shipping } = customerInfo;
  if (!Array.isArray(input.products) || input.products.length < 1 || input.products.length > PRINTSHRIMP_ORDER_MAX_PRINTS) throw new PrintShrimpOrderError("rejected");
  const products: PrintShrimpOrderProduct[] = input.products.map((value) => {
    const item = fields(value, ["size", "type", "paper_type", "variant", "image", "sku"]), size = inputText(item.size, 50), type = item.type;
    if (!(PRINTSHRIMP_ORDER_SIZES as readonly string[]).includes(size) || !["Print", "Frame", "FineArt"].includes(String(type)) || size === "8.5x11" && country !== "US") throw new PrintShrimpOrderError("rejected");
    if (type === "Print" && !["Matte", "Satin", "Gloss"].includes(String(item.paper_type)) || type === "Frame" && (!["Black", "White", "Oak"].includes(String(item.variant)) || ["A0", "6x8", "28x40", "30x40"].includes(size)) || type !== "Frame" && item.variant !== undefined || type !== "Print" && (item.paper_type !== undefined || shipping !== "standard")) throw new PrintShrimpOrderError("rejected");
    const specification = { size, type: type as PrintShrimpOrderProduct["type"], ...(item.paper_type === undefined ? {} : { paper_type: item.paper_type as "Matte" | "Satin" | "Gloss" }), ...(item.variant === undefined ? {} : { variant: item.variant as "Black" | "White" | "Oak" }) };
    if ((item.image !== undefined) === (item.sku !== undefined)) throw new PrintShrimpOrderError("rejected");
    if (item.sku !== undefined) return { ...specification, sku: inputText(item.sku, 100) };
    const image = fields(item.image, ["artwork_url"]);
    return { ...specification, image: { artwork_url: artworkUrl(image.artwork_url) } };
  });
  const payload: PrintShrimpOrderPayload = { external_order_number: reference, customerInfo, products };
  if (input.gift_message !== undefined && input.gift_message !== null && input.gift_message !== "") payload.gift_message = inputText(input.gift_message, 500);
  return payload;
}

function remoteOrder(value: unknown, expected: { externalReference: string; orderId?: string }, creation: boolean): PrintShrimpRemoteOrder {
  const root = object(value); if (root.success !== true) invalid(); const row = object(root.order), orderId = identifier(row.order_id), externalReference = safeText(row.external_order_number, 100), suppliedStatus = safeText(row.status, 100);
  if (externalReference !== expected.externalReference || expected.orderId && orderId !== expected.orderId || creation && suppliedStatus !== "Pending") invalid();
  const statuses = ["Pending", "Paid", "In Production", "Shipped", "Cancelled", "Reshipping"] as const;
  const status: PrintShrimpRemoteOrder["status"] = (statuses as readonly string[]).includes(suppliedStatus) ? suppliedStatus as PrintShrimpRemoteOrder["status"] : "In Production";
  let payment: PrintShrimpRemoteOrder["payment"];
  if (typeof row.paid === "boolean") payment = row.paid ? "paid" : "unpaid";
  else if (creation) payment = "unpaid";
  else invalid();
  const createdAt = nullableText(row.created_at, 80); if (createdAt !== null && !Number.isFinite(Date.parse(createdAt))) invalid();
  if (!Array.isArray(row.items) || row.items.length < 1 || row.items.length > PRINTSHRIMP_ORDER_MAX_PRINTS) invalid();
  const items = row.items.map((value) => {
    const item = object(value); if (item.fulfillable !== undefined && typeof item.fulfillable !== "boolean") invalid();
    return { id: identifier(item.id), sku: nullableText(item.sku, 150), size: safeText(item.size, 80), type: safeText(item.type, 80), paperType: nullableText(item.paper_type, 80), variant: nullableText(item.variant, 80), fulfillable: typeof item.fulfillable === "boolean" ? item.fulfillable : null, reasonCode: nullableText(item.reason_code, 120) };
  });
  const trackingNumber = nullableText(row.tracking, 150), carrier = nullableText(row.tracking_courier, 150);
  if (Boolean(trackingNumber) !== Boolean(carrier) || trackingNumber && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(trackingNumber)) invalid();
  const tracking = trackingNumber && carrier ? { number: trackingNumber, carrier } : null;
  // PrintShrimp documents only an order-level tracking pair. A label, Paid,
  // seller's `completed` tick or an unknown status cannot prove dispatch or
  // delivery, and no parcel quantities are inferred from this response.
  const dispatch = suppliedStatus === "Shipped" ? payment === "paid" && tracking ? "confirmed" : "unknown" : (statuses as readonly string[]).includes(suppliedStatus) ? "not_confirmed" : "unknown";
  return { orderId, externalReference, status, sourceStatus: suppliedStatus, payment, createdAt, items, tracking, dispatch, deliveredAt: null, parcelScope: "order_only" };
}
async function discard(response: Response) { try { await response.body?.cancel(); } catch { /* Discard diagnostics that may contain private customer data. */ } }
async function body(response: Response): Promise<unknown> {
  const reader = response.body?.getReader(); if (!reader) invalid(); const chunks: Uint8Array[] = []; let size = 0;
  try { while (true) { const next = await reader.read(); if (next.done) break; size += next.value.byteLength; if (size > 262_144) { await reader.cancel(); invalid(); } chunks.push(next.value); } }
  finally { reader.releaseLock(); }
  try { return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))); } catch { return invalid(); }
}

export function createPrintShrimpOrderProvider(options: { fetch?: typeof globalThis.fetch; timeoutMs?: number } = {}) {
  const fetcher = options.fetch ?? globalThis.fetch, timeoutMs = options.timeoutMs ?? 20_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) throw new Error("Use a supplier order timeout between 1 and 60000 milliseconds.");
  return { session(apiKey: string, hooks: { beforeRequest?: () => Promise<void> } = {}) {
    assertPrintShrimpApiKey(apiKey);
    async function request(method: "GET" | "POST", url: string, expected: { externalReference: string; orderId?: string }, payload?: PrintShrimpOrderPayload): Promise<PrintShrimpRemoteOrder | null> {
      await hooks.beforeRequest?.();
      const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([(async () => {
          let response: Response;
          try { response = await fetcher(url, { method, headers: { "x-api-key": apiKey, Accept: "application/json", ...(payload ? { "Content-Type": "application/json" } : {}) }, ...(payload ? { body: JSON.stringify(payload) } : {}), cache: "no-store", redirect: "error", signal: controller.signal }); }
          catch { throw new PrintShrimpOrderError(method === "POST" ? "outcome_unknown" : "transient"); }
          if (method === "GET" && response.status === 404) { await discard(response); return null; }
          if (response.status === 401 || response.status === 403) { await discard(response); throw new PrintShrimpOrderError(response.status === 401 ? "unauthorized" : "forbidden"); }
          if (response.status === 429) { await discard(response); throw new PrintShrimpOrderError("rate_limited", 60); }
          if (method === "POST" && response.status === 400) {
            let duplicate = false;
            try { const raw = object(await body(response)); duplicate = typeof raw.error === "string" && /external_order_number/iu.test(raw.error) && /already exists/iu.test(raw.error); } catch { /* Keep raw diagnostics private. */ }
            throw new PrintShrimpOrderError(duplicate ? "already_exists" : "rejected");
          }
          if (method === "POST" && response.status !== 201) { await discard(response); throw new PrintShrimpOrderError("outcome_unknown"); }
          if (method === "GET" && response.status !== 200) { await discard(response); throw new PrintShrimpOrderError(response.status >= 500 || response.status === 408 ? "transient" : "invalid_response"); }
          try { const result = remoteOrder(await body(response), expected, method === "POST"); if (payload && result.items.length !== payload.products.length) throw new PrintShrimpOrderError("invalid_response"); return result; }
          catch { throw new PrintShrimpOrderError(method === "POST" ? "outcome_unknown" : "invalid_response"); }
        })(), new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new PrintShrimpOrderError(method === "POST" ? "outcome_unknown" : "transient")); }, timeoutMs); })]);
      } finally { if (timer) clearTimeout(timer); controller.abort(); }
    }
    const session = {
      async create(value: PrintShrimpOrderPayload): Promise<PrintShrimpRemoteOrder> { const payload = validatePrintShrimpOrderPayload(value), result = await request("POST", PRINTSHRIMP_CREATE_ORDER_URL, { externalReference: payload.external_order_number }, payload); if (!result) throw new PrintShrimpOrderError("outcome_unknown"); return result; },
      lookup(input: { externalReference: string; orderId?: string }): Promise<PrintShrimpRemoteOrder | null> {
        const externalReference = inputText(input.externalReference, 100), orderId = input.orderId === undefined ? undefined : inputText(input.orderId, 160), query = new URLSearchParams(orderId ? { order_id: orderId } : { external_order_number: externalReference });
        return request("GET", PRINTSHRIMP_GET_ORDER_URL + "?" + query, { externalReference, ...(orderId ? { orderId } : {}) });
      },
    };
    return registerPilotProviderSession(session, { provider: "printshrimp", injectedTransport: options.fetch !== undefined });
  } };
}
export type PrintShrimpOrderProvider = ReturnType<typeof createPrintShrimpOrderProvider>;
export type PrintShrimpOrderSession = ReturnType<PrintShrimpOrderProvider["session"]>;
