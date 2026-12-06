import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";

import { ETSY_SCOPES, assertEtsyConfigured, assertEtsyIdentityAllowed, assertEtsyInitiatorAllowed, etsyDeploymentSummary, readEtsyConfiguration, type EtsyConfiguration } from "../lib/etsy/config";
import { createEtsyCrypto } from "../lib/etsy/crypto";
import { createEtsyProvider, EtsyProviderError } from "../lib/etsy/provider";

const configuration = (): EtsyConfiguration => ({
  clientId: "fixture-keystring", sharedSecret: "fixture-shared-secret", redirectUri: "https://doodlefleet.example.test/api/etsy/callback", encryptionKey: randomBytes(32).toString("base64"),
  deployment: { accessLevel: "commercial", approvalReference: "Fixture only: recorded Etsy commercial approval", approvedAt: "2026-11-20", approvedScopes: ["shops_r"], allowedUserIds: [], allowedEtsyUserIds: [] },
});

test("Etsy deployment approval is separate from merchant consent and gates own-shop and third-party access", () => {
  const config = configuration();
  assert.deepEqual(ETSY_SCOPES, ["shops_r"], "Only identification and the read-only shop health scope is requested.");
  const personal = { ...config, deployment: { ...config.deployment, accessLevel: "personal" as const, allowedUserIds: ["permitted-owner"], allowedEtsyUserIds: ["424242"] } };
  assert.doesNotThrow(() => assertEtsyInitiatorAllowed(personal, "permitted-owner"));
  assert.doesNotThrow(() => assertEtsyIdentityAllowed(personal, "424242"));
  assert.throws(() => assertEtsyInitiatorAllowed(personal, "another-merchant"));
  assert.throws(() => assertEtsyIdentityAllowed(personal, "999999"));
  assert.equal(etsyDeploymentSummary(personal, "permitted-owner").thirdPartyEnabled, false);
  assert.equal(etsyDeploymentSummary(config, "another-merchant").thirdPartyEnabled, true);
  for (const deployment of [
    { ...config.deployment, accessLevel: "disabled" as const },
    { ...config.deployment, approvalReference: null },
    { ...config.deployment, approvedAt: "2026-02-30" },
    { ...config.deployment, approvedScopes: ["listings_w"] },
    { ...personal.deployment, allowedEtsyUserIds: [] },
  ]) assert.throws(() => assertEtsyConfigured({ ...config, deployment }));
  const environment = {
    BETTER_AUTH_URL: "https://doodlefleet.example.test", ETSY_CLIENT_ID: config.clientId, ETSY_SHARED_SECRET: config.sharedSecret,
    ETSY_TOKEN_ENCRYPTION_KEY: config.encryptionKey, ETSY_APP_ACCESS_LEVEL: "commercial", ETSY_APP_APPROVAL_REFERENCE: config.deployment.approvalReference!, ETSY_APP_APPROVED_AT: config.deployment.approvedAt!, ETSY_APP_APPROVED_SCOPES: "shops_r",
  };
  assert.doesNotThrow(() => assertEtsyConfigured(readEtsyConfiguration(environment)));
  for (const uri of ["http://doodlefleet.example.test/api/etsy/callback", "https://another.example.test/api/etsy/callback", "https://doodlefleet.example.test/api/etsy/callback?token=unsafe", "https://doodlefleet.example.test/wrong-callback"]) assert.throws(() => assertEtsyConfigured(readEtsyConfiguration({ ...environment, ETSY_REDIRECT_URI: uri })));
  assert.throws(() => assertEtsyConfigured(readEtsyConfiguration({})));
});

test("Etsy credentials use random authenticated encryption bound to their exact shop or attempt", () => {
  const key = randomBytes(32).toString("base64");
  const crypto = createEtsyCrypto(key);
  const secret = "424242.fixture-access-token-that-must-remain-server-side";
  const first = crypto.encrypt(secret, "workspace-a/shop-a/access");
  const second = crypto.encrypt(secret, "workspace-a/shop-a/access");
  assert.notEqual(first, second);
  assert.doesNotMatch(first, /fixture-access-token/);
  assert.equal(crypto.decrypt(first, "workspace-a/shop-a/access"), secret);
  assert.throws(() => crypto.decrypt(first, "workspace-a/shop-b/access"));
  assert.throws(() => createEtsyCrypto(randomBytes(32).toString("base64")).decrypt(first, "workspace-a/shop-a/access"));
  const parts = first.split("."); parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  assert.throws(() => crypto.decrypt(parts.join("."), "workspace-a/shop-a/access"));
  assert.throws(() => createEtsyCrypto("not-a-stable-32-byte-key").encrypt(secret, "workspace-a/shop-a/access"));
});

test("Etsy PKCE, token exchange and identity health checks use only official read endpoints and safe server credentials", async () => {
  const config = configuration();
  const requests: { url: URL; init: RequestInit }[] = [];
  let mode: "ok" | "wrong_owner" | "rate_limit" | "revoked" | "timeout" | "server_failure" | "unauthorized" = "ok";
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    requests.push({ url, init });
    assert.ok(["api.etsy.com", "openapi.etsy.com"].includes(url.hostname), "Tests must never make a real provider request or accept a user-supplied provider host.");
    if (mode === "timeout") throw new DOMException("fixture-secret-provider-body", "AbortError");
    if (mode === "rate_limit") return Response.json({ error: "fixture-secret-provider-body" }, { status: 429, headers: { "retry-after": "17" } });
    if (mode === "server_failure") return Response.json({ error: "fixture-secret-provider-body" }, { status: 503 });
    if (mode === "unauthorized") return Response.json({ error: "fixture-secret-provider-body" }, { status: 401 });
    if (url.pathname.endsWith("/oauth/token")) {
      const fields = new URLSearchParams(String(init.body));
      if (mode === "revoked") return Response.json({ error: "invalid_grant", error_description: "fixture-secret-provider-body" }, { status: 400 });
      const refresh = fields.get("grant_type") === "refresh_token";
      return Response.json({ access_token: refresh ? "424242.refreshed-fixture-access" : "424242.fixture-access", refresh_token: refresh ? "424242.rotated-fixture-refresh" : "424242.fixture-refresh", token_type: "Bearer", expires_in: 3600, scope: "shops_r" });
    }
    if (url.pathname.endsWith("/users/me")) return Response.json({ user_id: 424242, shop_id: 10101 });
    if (url.pathname.endsWith("/shops/10101")) return Response.json({ user_id: mode === "wrong_owner" ? 999999 : 424242, shop_id: 10101, shop_name: "CosyHousePrints" });
    throw new Error("Unexpected mocked Etsy endpoint.");
  };
  const provider = createEtsyProvider(config, { fetch: transport });
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const authorization = new URL(provider.authorizationUrl({ state, codeVerifier: verifier }));
  assert.equal(authorization.origin, "https://www.etsy.com");
  assert.equal(authorization.searchParams.get("response_type"), "code");
  assert.equal(authorization.searchParams.get("client_id"), config.clientId);
  assert.equal(authorization.searchParams.get("redirect_uri"), config.redirectUri);
  assert.equal(authorization.searchParams.get("scope"), "shops_r");
  assert.equal(authorization.searchParams.get("state"), state);
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  assert.equal(authorization.searchParams.get("code_challenge"), createHash("sha256").update(verifier).digest("base64url"));
  assert.ok(!authorization.href.includes(verifier) && !authorization.href.includes(config.sharedSecret));
  const tokens = await provider.exchange({ code: "fixture-authorization-code", codeVerifier: verifier });
  assert.equal(tokens.accessToken, "424242.fixture-access"); assert.equal(tokens.refreshToken, "424242.fixture-refresh"); assert.equal(tokens.userId, "424242");
  const exchange = requests[0];
  assert.equal(exchange.init.method, "POST");
  const fields = new URLSearchParams(String(exchange.init.body));
  assert.equal(fields.get("grant_type"), "authorization_code"); assert.equal(fields.get("code_verifier"), verifier); assert.equal(fields.get("code"), "fixture-authorization-code"); assert.equal(fields.get("redirect_uri"), config.redirectUri);
  assert.deepEqual(await provider.verify(tokens.accessToken), { userId: "424242", shopId: "10101", shopName: "CosyHousePrints" });
  for (const request of requests.slice(1)) {
    const headers = new Headers(request.init.headers);
    assert.equal(headers.get("authorization"), `Bearer ${tokens.accessToken}`);
    assert.equal(headers.get("x-api-key"), config.clientId + ":" + config.sharedSecret);
  }
  const rotated = await provider.refresh(tokens.refreshToken);
  assert.equal(rotated.refreshToken, "424242.rotated-fixture-refresh");
  assert.equal(new URLSearchParams(String(requests.at(-1)!.init.body)).get("grant_type"), "refresh_token");
  mode = "wrong_owner";
  await assert.rejects(provider.verify(tokens.accessToken), (error: unknown) => error instanceof EtsyProviderError && ["authorization", "invalid_response"].includes(error.kind));
  for (const [failureMode, action, kind] of [
    ["rate_limit", () => provider.verify(tokens.accessToken), "transient"],
    ["timeout", () => provider.verify(tokens.accessToken), "transient"],
    ["server_failure", () => provider.verify(tokens.accessToken), "transient"],
    ["unauthorized", () => provider.verify(tokens.accessToken), "unauthorized"],
    ["revoked", () => provider.refresh(tokens.refreshToken), "revoked"],
  ] as const) {
    mode = failureMode;
    await assert.rejects(action(), (error: unknown) => error instanceof EtsyProviderError && error.kind === kind && !String(error).includes("fixture-secret-provider-body"));
  }
});

test("Etsy rejects incomplete or broader returned consent instead of assuming the requested scope was granted", async () => {
  const config = configuration();
  for (const scope of [undefined, "", "listings_w", "shops_r transactions_r", "shops_r profile_r"]) {
    const provider = createEtsyProvider(config, { fetch: async () => Response.json({ access_token: "424242.fixture-access", refresh_token: "424242.fixture-refresh", token_type: "Bearer", expires_in: 3600, ...(scope === undefined ? {} : { scope }) }) });
    await assert.rejects(provider.exchange({ code: "fixture-authorization-code", codeVerifier: randomBytes(48).toString("base64url") }), (error: unknown) => error instanceof EtsyProviderError && ["forbidden", "invalid_response"].includes(error.kind));
  }
});
