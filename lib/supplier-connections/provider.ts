import "server-only";

// Official reference checked 2026-12-02, last updated 2026-10-19:
// https://printshrimp.com/blogs/ai-agents/api-reference
// https://printshrimp.com/blogs/ai-agents/get-access
// A successful pricing read verifies the credential. The documented API has no
// account identity, permission introspection, wallet, payment or routing read.
export const PRINTSHRIMP_API_ORIGIN = "https://api.printshrimp.com";
export const PRINTSHRIMP_CHECK_URL = PRINTSHRIMP_API_ORIGIN + "/functions/v1/api-get-pricing?country=GB";
export const PRINTSHRIMP_DOCUMENTATION_VERSION = "2026-10-19";
export const PRINTSHRIMP_CHECK_ENDPOINT = "GET /api-get-pricing?country=GB";
export const PRINTSHRIMP_DOCUMENTATION_URL = "https://printshrimp.com/blogs/ai-agents/api-reference";

export type PrintShrimpPermission = { action: "pricing:read" | "orders:create"; basis: "checked" | "documented_full_key" };
export type PrintShrimpFunding =
  | { status: "unverified"; reason: "unsupported" }
  | { status: "confirmed"; reason: "verified_by_provider" }
  | { status: "failed"; reason: "insufficient_funds" | "payment_unavailable" };
export type PrintShrimpCapabilities = { accountIdentity: boolean; permissionIntrospection: boolean; walletBalance: boolean; paymentState: boolean; integrationRouting: boolean };
export type PrintShrimpVerification = {
  accountId: string | null;
  permissions: PrintShrimpPermission[];
  funding: PrintShrimpFunding;
  capabilities: PrintShrimpCapabilities;
  checkEndpoint: string;
  documentationVersion: string;
};
export type PrintShrimpProviderErrorKind = "unauthorized" | "forbidden" | "transient" | "invalid_response";
const messages: Record<PrintShrimpProviderErrorKind, string> = {
  unauthorized: "PrintShrimp did not accept this credential. Check or replace the API key in PrintShrimp Tools → Developer.",
  forbidden: "PrintShrimp did not permit the credential check. Confirm the account's API access before retrying.",
  transient: "PrintShrimp could not complete the check. Retry later; the last successful check remains recorded.",
  invalid_response: "PrintShrimp returned a response that could not be verified. Retry the check or contact the supplier.",
};
export class PrintShrimpProviderError extends Error {
  constructor(readonly kind: PrintShrimpProviderErrorKind, readonly retryAfterSeconds: number | null = null) {
    super(messages[kind]); this.name = "PrintShrimpProviderError";
  }
}

export function assertPrintShrimpApiKey(value: unknown): asserts value is string {
  if (typeof value !== "string" || !/^psk_live_[!-~]{32}$/u.test(value)) throw new PrintShrimpProviderError("unauthorized");
}
async function discard(response: Response) { try { await response.body?.cancel(); } catch { /* Never expose a provider stream exception. */ } }
async function body(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new PrintShrimpProviderError("invalid_response");
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      length += value.byteLength;
      if (length > 262_144) { await reader.cancel(); throw new PrintShrimpProviderError("invalid_response"); }
      chunks.push(value);
    }
  } catch (error) { if (error instanceof PrintShrimpProviderError) throw error; throw new PrintShrimpProviderError("transient"); }
  finally { reader.releaseLock(); }
  try { return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))) as unknown; }
  catch { throw new PrintShrimpProviderError("invalid_response"); }
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PrintShrimpProviderError("invalid_response");
  return value as Record<string, unknown>;
}
function verifyPricingResponse(value: unknown) {
  const payload = record(value);
  if (payload.success !== true || payload.country !== "United Kingdom" || payload.currency !== "GBP" || !Array.isArray(payload.sizes) || payload.sizes.length > 500) throw new PrintShrimpProviderError("invalid_response");
  for (const raw of payload.sizes) {
    const size = record(raw);
    if (typeof size.size !== "string" || !size.size || size.size.length > 100 || /[\u0000-\u001f\u007f]/u.test(size.size)) throw new PrintShrimpProviderError("invalid_response");
    for (const name of ["print", "frame", "fine_art"] as const) {
      if (size[name] === null) continue;
      const cost = record(size[name]);
      for (const field of ["price", "shipping", "vat_amount", "net_price"] as const) if (typeof cost[field] !== "number" || !Number.isFinite(cost[field]) || cost[field] < 0 || cost[field] > 1_000_000_000) throw new PrintShrimpProviderError("invalid_response");
      if (typeof cost.vat_rate !== "number" || !Number.isFinite(cost.vat_rate) || cost.vat_rate < 0 || cost.vat_rate > 1) throw new PrintShrimpProviderError("invalid_response");
    }
  }
}

export function createPrintShrimpProvider(options: { fetch?: typeof globalThis.fetch; timeoutMs?: number } = {}) {
  const fetcher = options.fetch ?? globalThis.fetch, timeoutMs = options.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) throw new Error("Use a supplier request timeout between 1 and 30000 milliseconds.");
  return {
    async verify(apiKey: string): Promise<PrintShrimpVerification> {
      assertPrintShrimpApiKey(apiKey);
      let response: Response;
      try { response = await fetcher(PRINTSHRIMP_CHECK_URL, { method: "GET", headers: { "x-api-key": apiKey, Accept: "application/json" }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs) }); }
      catch { throw new PrintShrimpProviderError("transient"); }
      if (response.status === 401) { await discard(response); throw new PrintShrimpProviderError("unauthorized"); }
      if (response.status === 403) { await discard(response); throw new PrintShrimpProviderError("forbidden"); }
      if (response.status === 429 || response.status === 408 || response.status >= 500) { const backoff = response.status === 429 ? 60 : null; await discard(response); throw new PrintShrimpProviderError("transient", backoff); }
      if (response.status !== 200) { await discard(response); throw new PrintShrimpProviderError("invalid_response"); }
      verifyPricingResponse(await body(response));
      return {
        accountId: null,
        permissions: [{ action: "pricing:read", basis: "checked" }, { action: "orders:create", basis: "documented_full_key" }],
        funding: { status: "unverified", reason: "unsupported" },
        capabilities: { accountIdentity: false, permissionIntrospection: false, walletBalance: false, paymentState: false, integrationRouting: false },
        checkEndpoint: PRINTSHRIMP_CHECK_ENDPOINT,
        documentationVersion: PRINTSHRIMP_DOCUMENTATION_VERSION,
      };
    },
  };
}

export type PrintShrimpProvider = ReturnType<typeof createPrintShrimpProvider>;
