import "server-only";

import { createHash } from "node:crypto";
import { assertEtsyConfigured, etsyConsentScopes, ETSY_SUPPORTED_SCOPES, ETSY_SCOPES, type EtsyConfiguration } from "@/lib/etsy/config";

export const ETSY_AUTHORIZE_URL = "https://www.etsy.com/oauth/connect";
export const ETSY_TOKEN_URL = "https://api.etsy.com/v3/public/oauth/token";
export const ETSY_API_ORIGIN = "https://api.etsy.com";
export type EtsyTokens = { accessToken: string; refreshToken: string; expiresIn: number; scopes: string[]; userId: string };
export type EtsyIdentity = { userId: string; shopId: string; shopName: string };
export type EtsyProviderErrorKind = "unauthorized" | "revoked" | "transient" | "forbidden" | "authorization" | "invalid_response";
const messages: Record<EtsyProviderErrorKind, string> = {
  unauthorized: "Etsy did not accept the current access credential.",
  revoked: "Etsy access has expired or been revoked. Reconnect the original Etsy shop.",
  transient: "Etsy could not complete this check right now. Retry the connection check later.",
  forbidden: "Etsy did not permit this request. Check the app's approval and permitted access before retrying.",
  authorization: "Etsy could not complete this consent attempt. Start a new connection attempt.",
  invalid_response: "Etsy returned information that could not be verified. Retry the connection check.",
};
export class EtsyProviderError extends Error {
  readonly kind: EtsyProviderErrorKind;
  readonly retryAfterSeconds: number | null;
  constructor(kind: EtsyProviderErrorKind, retryAfterSeconds: number | null = null) { super(messages[kind]); this.name = "EtsyProviderError"; this.kind = kind; this.retryAfterSeconds = retryAfterSeconds; }
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new EtsyProviderError("invalid_response");
  return value as Record<string, unknown>;
}
function identifier(value: unknown): string {
  const clean = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof clean !== "string" || !/^[1-9]\d{0,18}$/u.test(clean) || BigInt(clean) > 9_223_372_036_854_775_807n) throw new EtsyProviderError("invalid_response");
  return clean;
}
function token(value: unknown): string {
  if (typeof value !== "string" || value.length < 3 || value.length > 16_384 || /[\u0000-\u0020\u007f]/u.test(value)) throw new EtsyProviderError("invalid_response");
  return value;
}
function tokenUserId(value: string): string {
  const separator = value.indexOf(".");
  if (separator < 1 || separator === value.length - 1) throw new EtsyProviderError("invalid_response");
  return identifier(value.slice(0, separator));
}
function retryAfter(response: Response): number | null {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const seconds = /^\d+$/u.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isSafeInteger(seconds) && seconds >= 0 ? Math.min(seconds, 86_400) : null;
}
async function json(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new EtsyProviderError("invalid_response");
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 131_072) { await reader.cancel(); throw new EtsyProviderError("invalid_response"); }
      chunks.push(value);
    }
  } catch (error) { if (error instanceof EtsyProviderError) throw error; throw new EtsyProviderError("transient"); }
  finally { reader.releaseLock(); }
  try { return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))) as unknown; }
  catch { throw new EtsyProviderError("invalid_response"); }
}
async function discard(response: Response) { try { await response.body?.cancel(); } catch { /* Provider stream failures cannot escape with sensitive details. */ } }
export function createEtsyProvider(config: EtsyConfiguration, options: { fetch?: typeof globalThis.fetch; timeoutMs?: number } = {}) {
  const fetcher = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) throw new Error("Use an Etsy request timeout between 1 and 30000 milliseconds.");
  async function request(url: string, init: RequestInit, context: "api" | "exchange" | "refresh"): Promise<Record<string, unknown>> {
    assertEtsyConfigured(config);
    let response: Response;
    try { response = await fetcher(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs) }); }
    catch { throw new EtsyProviderError("transient"); }
    if (response.status === 429 || response.status === 408 || response.status >= 500) { await discard(response); throw new EtsyProviderError("transient", retryAfter(response)); }
    if (response.status === 401) { await discard(response); throw new EtsyProviderError(context === "api" ? "unauthorized" : context === "refresh" ? "revoked" : "authorization"); }
    if (response.status === 403) { await discard(response); throw new EtsyProviderError("forbidden"); }
    if (!response.ok) {
      if (context !== "api") {
        let payload: Record<string, unknown> | null = null;
        try { payload = object(await json(response)); } catch { /* Only safe error codes affect classification. */ }
        if (context === "refresh" && ["invalid_grant", "invalid_token"].includes(String(payload?.error))) throw new EtsyProviderError("revoked");
        throw new EtsyProviderError("authorization");
      }
      await discard(response);
      throw new EtsyProviderError("invalid_response");
    }
    return object(await json(response));
  }
  function headers(accessToken?: string) {
    return { "x-api-key": config.clientId + ":" + config.sharedSecret, ...(accessToken ? { Authorization: "Bearer " + token(accessToken) } : {}) };
  }
  function scopeList(value: readonly string[]) {
    const result = [...new Set(value)];
    if (!ETSY_SCOPES.every((scope) => result.includes(scope)) || result.some((scope) => !(ETSY_SUPPORTED_SCOPES as readonly string[]).includes(scope))) throw new EtsyProviderError("forbidden");
    return result;
  }
  async function obtain(parameters: URLSearchParams, context: "exchange" | "refresh", knownScopes?: readonly string[]): Promise<EtsyTokens> {
    const value = await request(ETSY_TOKEN_URL, { method: "POST", headers: { ...headers(), "Content-Type": "application/x-www-form-urlencoded; charset=utf-8", Accept: "application/json" }, body: parameters.toString() }, context);
    const accessToken = token(value.access_token); const refreshToken = token(value.refresh_token);
    const userId = tokenUserId(accessToken);
    if (tokenUserId(refreshToken) !== userId || value.token_type !== "Bearer" || typeof value.expires_in !== "number" || !Number.isSafeInteger(value.expires_in) || value.expires_in < 1 || value.expires_in > 86_400 || value.scope !== undefined && typeof value.scope !== "string") throw new EtsyProviderError("invalid_response");
    // OAuth permits an omitted scope when the existing/requested grant is
    // unchanged. Only the caller's bound grant can supply that information.
    if (value.scope === undefined && !knownScopes) throw new EtsyProviderError("invalid_response");
    const ceiling = scopeList(knownScopes ?? etsyConsentScopes(config));
    const scopes = scopeList(value.scope === undefined ? ceiling : String(value.scope).split(/\s+/u).filter(Boolean));
    if (scopes.some((scope) => !ceiling.includes(scope)) || context === "exchange" && ceiling.some((scope) => !scopes.includes(scope))) throw new EtsyProviderError("forbidden");
    return { accessToken, refreshToken, expiresIn: value.expires_in, scopes, userId };
  }
  return {
    authorizationUrl({ state, codeVerifier, scopes: requested }: { state: string; codeVerifier: string; scopes?: readonly string[] }): string {
      assertEtsyConfigured(config);
      if (!/^[A-Za-z0-9_-]{43,128}$/u.test(state) || !/^[A-Za-z0-9._~-]{43,128}$/u.test(codeVerifier)) throw new EtsyProviderError("authorization");
      const url = new URL(ETSY_AUTHORIZE_URL);
      const scopes = scopeList(requested ?? etsyConsentScopes(config));
      if (scopes.some((scope) => !config.deployment.approvedScopes.includes(scope))) throw new EtsyProviderError("forbidden");
      url.search = new URLSearchParams({ response_type: "code", client_id: config.clientId, redirect_uri: config.redirectUri, scope: scopes.join(" "), state, code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"), code_challenge_method: "S256" }).toString();
      return url.href;
    },
    exchange({ code, codeVerifier, scopes }: { code: string; codeVerifier: string; scopes?: readonly string[] }): Promise<EtsyTokens> {
      if (typeof code !== "string" || !code || code.length > 4096 || /[\r\n\u0000]/u.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/u.test(codeVerifier)) throw new EtsyProviderError("authorization");
      if (scopes?.some((scope) => !config.deployment.approvedScopes.includes(scope))) throw new EtsyProviderError("forbidden");
      return obtain(new URLSearchParams({ grant_type: "authorization_code", client_id: config.clientId, redirect_uri: config.redirectUri, code, code_verifier: codeVerifier }), "exchange", scopes);
    },
    refresh(refreshToken: string, previousScopes?: readonly string[]): Promise<EtsyTokens> {
      return obtain(new URLSearchParams({ grant_type: "refresh_token", client_id: config.clientId, refresh_token: token(refreshToken) }), "refresh", previousScopes);
    },
    async verify(accessToken: string): Promise<EtsyIdentity> {
      const prefix = tokenUserId(token(accessToken));
      const self = await request(ETSY_API_ORIGIN + "/v3/application/users/me", { method: "GET", headers: { ...headers(accessToken), Accept: "application/json" } }, "api");
      const userId = identifier(self.user_id); const shopId = identifier(self.shop_id);
      if (prefix !== userId) throw new EtsyProviderError("invalid_response");
      const shop = await request(ETSY_API_ORIGIN + "/v3/application/shops/" + shopId, { method: "GET", headers: { ...headers(accessToken), Accept: "application/json" } }, "api");
      if (identifier(shop.shop_id) !== shopId || identifier(shop.user_id) !== userId || typeof shop.shop_name !== "string" || !shop.shop_name.trim() || shop.shop_name.length > 200 || /[\u0000-\u001f\u007f]/u.test(shop.shop_name)) throw new EtsyProviderError("invalid_response");
      return { userId, shopId, shopName: shop.shop_name.trim() };
    },
  };
}
export type EtsyProvider = ReturnType<typeof createEtsyProvider>;
