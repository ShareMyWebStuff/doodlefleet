import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { createEtsyCrypto } from "../lib/etsy/crypto";
import { PrintShrimpConfigurationError, printShrimpConfigurationIssue, readPrintShrimpConfiguration } from "../lib/supplier-connections/config";
import { createPrintShrimpCrypto, PrintShrimpCredentialError } from "../lib/supplier-connections/crypto";
import { assertPrintShrimpApiKey, createPrintShrimpProvider, PRINTSHRIMP_CHECK_ENDPOINT, PRINTSHRIMP_CHECK_URL, PrintShrimpProviderError, type PrintShrimpProviderErrorKind } from "../lib/supplier-connections/provider";

const key = "psk_live_" + "F".repeat(32);
const secret = "supplier-canary-never-return-or-log-this-provider-payload";
const cost = { price: 7, shipping: 4, vat_rate: 0.2, vat_amount: 1.1666666667, net_price: 5.8333333333 };
const pricing = () => ({ success: true, country: "United Kingdom", currency: "GBP", sizes: [{ size: "A4", label: "A4", print: cost, frame: null, fine_art: null }] });
const safeFailure = (kind: PrintShrimpProviderErrorKind) => (error: unknown) => error instanceof PrintShrimpProviderError && error.kind === kind && !String(error).includes(secret) && !String(error).includes(key);

test("PP064 supplier encryption configuration is separate, stable and never exposes an invalid key", () => {
  const encryptionKey = randomBytes(32).toString("base64");
  assert.deepEqual(readPrintShrimpConfiguration({ PRINTSHRIMP_CREDENTIAL_ENCRYPTION_KEY: encryptionKey, ETSY_TOKEN_ENCRYPTION_KEY: "another-vault" }), { encryptionKey });
  assert.equal(printShrimpConfigurationIssue({ encryptionKey }), null);
  assert.match(printShrimpConfigurationIssue(readPrintShrimpConfiguration({})) ?? "", /PRINTSHRIMP_CREDENTIAL_ENCRYPTION_KEY/u);
  for (const candidate of ["", secret, randomBytes(31).toString("base64"), encryptionKey.replace(/=$/u, "")]) {
    assert.throws(() => createPrintShrimpCrypto(candidate).encrypt(key, "workspace-a/account-a/1"), (error) => error instanceof PrintShrimpConfigurationError && !String(error).includes(secret));
  }
});

test("PP064 supplier credentials are authenticated and bound to workspace, connection and generation", () => {
  const encryptionKey = randomBytes(32).toString("base64"), vault = createPrintShrimpCrypto(encryptionKey), context = "workspace-a/account-a/1";
  const first = vault.encrypt(key, context), second = vault.encrypt(key, context);
  assert.notEqual(first, second); assert.ok(first.startsWith("ps1.")); assert.ok(!first.includes(key));
  assert.equal(vault.decrypt(first, context), key);
  for (const other of ["workspace-b/account-a/1", "workspace-a/account-b/1", "workspace-a/account-a/2", ""]) assert.throws(() => vault.decrypt(first, other), PrintShrimpCredentialError);
  assert.throws(() => createPrintShrimpCrypto(randomBytes(32).toString("base64")).decrypt(first, context), PrintShrimpCredentialError);
  const parts = first.split("."); parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  assert.throws(() => vault.decrypt(parts.join("."), context), PrintShrimpCredentialError);
  for (const malformed of ["", "ps1.A.A.A", first + ".extra", first.replace("ps1.", "v1."), first + "="]) assert.throws(() => vault.decrypt(malformed, context), PrintShrimpCredentialError);
  const etsyEnvelope = createEtsyCrypto(encryptionKey).encrypt(key, context);
  assert.throws(() => vault.decrypt(etsyEnvelope.replace(/^v1\./u, "ps1."), context), PrintShrimpCredentialError, "Domain separation holds even when an attacker rewrites the envelope version.");
});

test("PP064 credential verification calls only the official documented free pricing read", async () => {
  let calls = 0;
  const provider = createPrintShrimpProvider({ fetch: async (input, init) => {
    calls++; assert.equal(String(input), PRINTSHRIMP_CHECK_URL); assert.equal(init?.method, "GET"); assert.equal(init?.body, undefined);
    assert.equal(init?.redirect, "error"); assert.equal(init?.cache, "no-store"); assert.ok(init?.signal instanceof AbortSignal);
    assert.equal(new Headers(init?.headers).get("x-api-key"), key); assert.equal(new Headers(init?.headers).get("accept"), "application/json");
    assert.ok(!String(input).includes(key));
    return Response.json({ ...pricing(), account_id: "forged-provider-account", wallet_balance: 999999, payment_status: "paid", permissions: [secret] });
  } });
  const checked = await provider.verify(key);
  assert.equal(calls, 1); assert.equal(checked.accountId, null); assert.equal(checked.checkEndpoint, PRINTSHRIMP_CHECK_ENDPOINT);
  assert.deepEqual(checked.permissions, [{ action: "pricing:read", basis: "checked" }, { action: "orders:create", basis: "documented_full_key" }]);
  assert.deepEqual(checked.funding, { status: "unverified", reason: "unsupported" });
  assert.deepEqual(checked.capabilities, { accountIdentity: false, permissionIntrospection: false, walletBalance: false, paymentState: false, integrationRouting: false });
  for (const forbidden of [key, secret, "forged-provider-account", "wallet_balance", "payment_status"]) assert.ok(!JSON.stringify(checked).includes(forbidden));
});

test("PP064 provider authentication failures and retryable checks use constant safe messages", async () => {
  for (const [status, kind] of [[401, "unauthorized"], [403, "forbidden"], [429, "transient"], [408, "transient"], [500, "transient"], [503, "transient"], [400, "invalid_response"], [404, "invalid_response"], [405, "invalid_response"], [302, "invalid_response"]] as const) {
    const provider = createPrintShrimpProvider({ fetch: async () => new Response(secret + key, { status, headers: { location: "https://attacker.example.test/" + secret, "retry-after": "1" } }) });
    await assert.rejects(provider.verify(key), (error) => safeFailure(kind)(error) && error instanceof PrintShrimpProviderError && error.retryAfterSeconds === (status === 429 ? 60 : null));
  }
  await assert.rejects(createPrintShrimpProvider({ fetch: async () => { throw new Error(secret + key); } }).verify(key), safeFailure("transient"));
});

test("PP064 malformed keys never reach the supplier and never enter error messages", async () => {
  let calls = 0; const provider = createPrintShrimpProvider({ fetch: async () => { calls++; return Response.json(pricing()); } });
  for (const candidate of ["", secret, "psk_test_" + "x".repeat(32), "psk_live_" + "x".repeat(31), key + "\r\nx-secret:" + secret, key + " ", null]) {
    assert.throws(() => assertPrintShrimpApiKey(candidate), safeFailure("unauthorized"));
    await assert.rejects(provider.verify(candidate as string), safeFailure("unauthorized"));
  }
  assert.equal(calls, 0); assert.doesNotThrow(() => assertPrintShrimpApiKey(key));
});

test("PP064 HTTP200 alone cannot verify a malformed or unrelated provider response", async () => {
  for (const payload of [null, [], {}, { ...pricing(), success: false }, { ...pricing(), country: "United States" }, { ...pricing(), currency: "USD" }, { ...pricing(), sizes: {} }, { ...pricing(), sizes: Array(501).fill(null) }, { ...pricing(), sizes: [{}] }, { ...pricing(), sizes: [{ size: "A4", print: { ...cost, shipping: -1 }, frame: null, fine_art: null }] }, { ...pricing(), sizes: [{ size: "A4", print: { ...cost, vat_rate: 1.1 }, frame: null, fine_art: null }] }]) {
    await assert.rejects(createPrintShrimpProvider({ fetch: async () => Response.json(payload) }).verify(key), safeFailure("invalid_response"));
  }
  for (const payload of [secret + key, '{"success":true,"country":"United Kingdom","currency":"GBP","sizes":[],"padding":"' + "x".repeat(262_144) + '"}']) await assert.rejects(createPrintShrimpProvider({ fetch: async () => new Response(payload) }).verify(key), safeFailure("invalid_response"));
});

test("PP064 timeout and broken response streams stay bounded and redact provider exceptions", async () => {
  await assert.rejects(createPrintShrimpProvider({ timeoutMs: 1, fetch: async (_url, init) => {
    await new Promise((resolve) => setTimeout(resolve, 15)); assert.equal(init?.signal?.aborted, true); throw new DOMException(secret + key, "AbortError");
  } }).verify(key), safeFailure("transient"));
  const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.error(new Error(secret + key)); } });
  await assert.rejects(createPrintShrimpProvider({ fetch: async () => new Response(stream) }).verify(key), safeFailure("transient"));
  for (const timeoutMs of [0, -1, 30_001, 1.5, Infinity]) assert.throws(() => createPrintShrimpProvider({ timeoutMs }));
});
