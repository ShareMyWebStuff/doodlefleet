import assert from "node:assert/strict";
import test from "node:test";
import { createEtsyReceiptProvider, parseEtsyReceiptJson, type EtsyReceiptContext } from "../lib/etsy/receipt-provider";
import type { EtsyConfiguration } from "../lib/etsy/config";
import { EtsyProviderError } from "../lib/etsy/provider";
import { randomUUID } from "node:crypto";
import { createEtsyProvider } from "../lib/etsy/provider";
import { createEtsyConnectionService } from "../lib/etsy/connections";
import { createEtsyCrypto } from "../lib/etsy/crypto";
import { etsyConsentScopes, etsyReceiptConsentScopes } from "../lib/etsy/config";
import { WorkspaceAccessError } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors } from "./helpers/listing-editor-fixtures";
import { etsyImportConnectionFixture } from "./helpers/etsy-import-fixtures";

const context: EtsyReceiptContext = { shopId: "local-shop", shopName: "CosyHousePrints", externalShopId: "10101", externalShopName: "CosyHousePrints", etsyUserId: "424242", generation: 1, connectionId: "verified-connection" };
const secret = "PRIVATE_PROVIDER_SECRET_DO_NOT_LOG", personal = "PRIVATE_BUYER_EMAIL_AND_ADDRESS", scopes = ["shops_r", "transactions_r"];
function configuration(): EtsyConfiguration { return { clientId: "fixture-order-key", sharedSecret: secret, redirectUri: "https://doodlefleet.example.test/api/etsy/callback", encryptionKey: Buffer.alloc(32, 6).toString("base64"), deployment: { accessLevel: "commercial", approvalReference: "PP031 fixture only", approvedAt: "2026-11-20", approvedScopes: [...scopes], allowedUserIds: [], allowedEtsyUserIds: [] } }; }
const price = (amount: number | string, divisor = 100) => ({ amount, divisor, currency_code: "GBP" });
function rawTransaction(transactionId = "81001", receiptId = "71001") { return { transaction_id: transactionId, receipt_id: receiptId, seller_user_id: "424242", listing_id: "61001", product_id: "6100101", sku: "KINGFISHER-A4", title: "Kingfisher A4 print", quantity: 2, is_digital: false, create_timestamp: 1796284800, paid_timestamp: 1796284810, price: price(2000), shipping_cost: price(300), variations: [{ property_id: 513, value_id: 701, formatted_name: "Size", formatted_value: "A4" }], product_data: [{ property_id: 513, property_name: "Size", scale_id: null, value_ids: [701], values: ["A4"] }], buyer_email: personal, description: personal }; }
function rawReceipt(receiptId = "71001") { return { receipt_id: receiptId, seller_user_id: "424242", status: "paid", is_paid: true, is_shipped: false, created_timestamp: 1796284800, updated_timestamp: 1796284900, country_iso: "GB" as string | null, grandtotal: price(5800), subtotal: price(5500), total_price: price(5500), total_shipping_cost: price(300), total_tax_cost: price(0), total_vat_cost: price(0), discount_amt: price(0), gift_wrap_price: price(0), transactions: [rawTransaction("81001", receiptId), { ...rawTransaction("81002", receiptId), listing_id: "61002", product_id: "6100201", sku: "BOTANICAL-A4", quantity: 1, title: "Botanical A4 print", price: price(1500) }], refunds: [] as { amount: ReturnType<typeof price>; created_timestamp: number; status: string; reason?: string }[], name: personal, buyer_email: personal, first_line: personal, formatted_address: personal, gift_message: personal, message_from_buyer: personal }; }
function fixture() {
  const config = configuration(), calls: { method: string; path: string; query: string }[] = [];
  let rows = [rawReceipt()], listRows: typeof rows | null = null, declaredTransactions: number | null = null, authoritative: ReturnType<typeof rawTransaction>[] | null = null, failure = 0, retryDelay = "17", delay = false, rawBody: string | null = null;
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input)); calls.push({ method: init?.method ?? "GET", path: url.pathname, query: url.search }); assert.equal(init?.method, "GET"); assert.equal(url.origin, "https://api.etsy.com"); assert.equal(new Headers(init?.headers).get("x-api-key"), config.clientId + ":" + secret); assert.equal(new Headers(init?.headers).get("authorization"), "Bearer 424242.order-test-access");
    if (delay) return new Promise<Response>(() => {});
    if (failure) return new Response(personal, { status: failure, headers: { "retry-after": retryDelay } });
    if (rawBody !== null) return new Response(rawBody, { headers: { "Content-Type": "application/json" } });
    const prefix = "/v3/application/shops/10101/receipts";
    if (url.pathname === prefix) { assert.equal(url.searchParams.has("was_paid"), false); assert.equal(url.searchParams.has("was_canceled"), false); assert.equal(url.searchParams.get("sort_on"), "updated"); assert.equal(url.searchParams.get("sort_order"), "asc"); const selected = listRows ?? rows, offset = Number(url.searchParams.get("offset")); return Response.json({ count: selected.length, results: selected.slice(offset, offset + Number(url.searchParams.get("limit"))) }); }
    const match = url.pathname.match(/^\/v3\/application\/shops\/10101\/receipts\/([1-9]\d*)(\/transactions)?$/u), row = rows.find((row) => row.receipt_id === match?.[1]); if (!row) return new Response("Unavailable", { status: 404 });
    if (match?.[2]) { assert.equal(url.searchParams.has("limit"), false); assert.equal(url.searchParams.has("offset"), false); const lines = authoritative ?? row.transactions; return Response.json({ count: declaredTransactions ?? lines.length, results: lines }); }
    return Response.json(row);
  };
  return { config, calls, transport, session: (hooks = { grantedScopes: scopes }) => createEtsyReceiptProvider(config, { fetch: transport, timeoutMs: 25 }).session("424242.order-test-access", context, hooks), setRows(value: typeof rows) { rows = value; }, setListRows(value: typeof rows) { listRows = value; }, transactions(value: ReturnType<typeof rawTransaction>[], count: number | null = null) { authoritative = value; declaredTransactions = count; }, fail(status: number, retryAfter = "17") { failure = status; retryDelay = retryAfter; }, hang() { delay = true; }, raw(value: string) { rawBody = value; } };
}
const window = { minLastModified: 1796284800, maxLastModified: 1796285900, offset: 0, limit: 1 };
function safeError(kind: string) { return (error: unknown) => { assert.ok(error instanceof EtsyProviderError); assert.equal(error.kind, kind); assert.equal(error.message.includes(personal), false); assert.equal(error.message.includes(secret), false); return true; }; }

test("receipt pages remain header-only, unfiltered and use exact observed offsets", async () => {
  const value = fixture(), first = rawReceipt(), canceled = { ...rawReceipt("71002"), updated_timestamp: 1796285000, status: "canceled", is_paid: false }; value.setRows([first, canceled]); const session = value.session();
  const page = await session.listReceipts(window); assert.equal(page.count, 2); assert.equal(page.nextOffset, 1); assert.equal("transactions" in page.receipts[0], false); assert.equal(value.calls.length, 1);
  const next = await session.listReceipts({ ...window, offset: 1 }); assert.equal(next.nextOffset, null); assert.equal(next.receipts[0].status, "canceled"); assert.equal(next.receipts[0].isPaid, false); assert.equal(JSON.stringify(next).includes(personal), false);
});

test("current receipts retain exact line identity, quantities, rational money and adjustments without buyer PII", async () => {
  const value = fixture(), receipt = await value.session().getReceipt("71001"); assert.ok(receipt); assert.deepEqual(receipt.transactions.map((row) => [row.transactionId, row.sku, row.quantity]), [["81001", "KINGFISHER-A4", 2], ["81002", "BOTANICAL-A4", 1]]); assert.deepEqual(receipt.transactions[0].price, { amount: "2000", divisor: 100, currency: "GBP" }); assert.equal(receipt.transactions[0].productId, "6100101"); assert.equal(receipt.transactions[0].variations[0].propertyId, "513"); assert.notEqual(receipt.transactions[0].productId, receipt.transactions[0].variations[0].propertyId); assert.equal(JSON.stringify(receipt).includes(personal), false);
  const fractionalCoupons = rawReceipt(); Object.assign(fractionalCoupons.transactions[0], { buyer_coupon: 0.5, shop_coupon: 1.25 }); value.setRows([fractionalCoupons]); assert.equal((await value.session().getReceipt("71001"))?.transactions.length, 2);
  const canceled = { ...rawReceipt(), status: "canceled", is_paid: false, country_iso: null, refunds: [{ amount: price(500), created_timestamp: 1796285000, status: "refunded", reason: personal }] }; value.setListRows([rawReceipt()]); value.setRows([canceled]); const session = value.session(); assert.equal((await session.listReceipts(window)).receipts[0].isPaid, true); const current = await session.getReceipt("71001"); assert.equal(current?.status, "canceled"); assert.equal(current?.isPaid, false); assert.equal(current?.countryIso, null); assert.deepEqual(current?.refunds[0], { amount: { amount: "500", divisor: 100, currency: "GBP" }, createdTimestamp: 1796285000, status: "refunded" }); assert.equal(JSON.stringify(current).includes(personal), false); assert.ok(value.calls.every((call) => call.method === "GET"));
});

test("by-receipt transaction count is complete, distinct purchases sharing a SKU are retained", async () => {
  const value = fixture(), first = rawTransaction(), second = { ...rawTransaction("81002"), quantity: 1 }, receipt = { ...rawReceipt(), transactions: [first] }; value.setRows([receipt]); value.transactions([first, second]); assert.equal((await value.session().getReceipt("71001"))?.transactions.length, 2);
  value.transactions([first, second], 3); await assert.rejects(value.session().getReceipt("71001"), safeError("invalid_response"));
  value.transactions([first, first]); await assert.rejects(value.session().getReceipt("71001"), safeError("invalid_response"));
  value.transactions([{ ...first, receipt_id: "99999" }]); await assert.rejects(value.session().getReceipt("71001"), safeError("invalid_response"));
});

test("current-schema nullable evidence and zero-quantity adjustments remain explicit", async () => {
  const value = fixture(), source = rawReceipt(); source.status = "partially refunded";
  Object.assign(source.transactions[0], { title: null, quantity: 0, sku: " " }); Object.assign(source.transactions[0].product_data[0], { property_name: null });
  Object.assign(source.transactions[0].variations[0], { property_id: -1, value_id: 0, question_id: null });
  Object.assign(source, { refunds: [{ amount: price(500), created_timestamp: 1796285000, status: null }] }); value.setRows([source]);
  const receipt = await value.session().getReceipt("71001"); assert.ok(receipt); assert.equal(receipt.status, "partially refunded"); assert.equal(receipt.isPaid, true); assert.equal(receipt.transactions[0].quantity, 0); assert.equal(receipt.transactions[0].title, null); assert.equal(receipt.transactions[0].sku, " "); assert.equal(receipt.transactions[0].productData[0].propertyName, null); assert.equal(receipt.transactions[0].variations[0].propertyId, "-1"); assert.equal(receipt.transactions[0].variations[0].valueId, "0"); assert.equal(receipt.refunds[0].status, null);
});

test("a canceled or refunded current receipt may omit transactions while a paid purchase requires its lines", async () => {
  const value = fixture(); value.setRows([{ ...rawReceipt(), status: "canceled", is_paid: false, transactions: [] }]); value.transactions([], 0);
  const canceled = await value.session().getReceipt("71001"); assert.equal(canceled?.status, "canceled"); assert.equal(canceled?.isPaid, false); assert.deepEqual(canceled?.transactions, []);
  value.setRows([{ ...rawReceipt(), status: "fully refunded", transactions: [] }]); assert.deepEqual((await value.session().getReceipt("71001"))?.transactions, []);
  value.setRows([{ ...rawReceipt(), transactions: [] }]); await assert.rejects(value.session().getReceipt("71001"), safeError("invalid_response"));
});

test("receipt IDs retain bare int64 JSON lexemes, and money is never rounded through a float", async () => {
  const parsed = parseEtsyReceiptJson('{"receipt_id":9223372036854775806,"amount":9223372036854775805}') as Record<string, unknown>; assert.deepEqual(parsed, { receipt_id: "9223372036854775806", amount: "9223372036854775805" });
  const value = fixture(), large = { ...rawReceipt("9223372036854775806"), grandtotal: price("9223372036854775805", 1000) }; value.raw(JSON.stringify({ count: 1, results: [large] }).replaceAll('"9223372036854775806"', "9223372036854775806")); assert.equal((await value.session().listReceipts(window)).receipts[0].receiptId, "9223372036854775806");
  value.raw('{"count":1,"results":[{"receipt_id":9223372036854775808,"seller_user_id":424242,"created_timestamp":1796284800,"updated_timestamp":1796284900,"is_paid":true,"status":"paid"}]}'); await assert.rejects(value.session().listReceipts(window), safeError("invalid_response"));
});

test("order reads fail closed for malformed pages, wrong seller, unknown grants and changed authority", async () => {
  const value = fixture(); value.setRows([{ ...rawReceipt(), seller_user_id: "55555" }]); await assert.rejects(value.session().listReceipts(window), safeError("invalid_response")); value.setRows([rawReceipt()]);
  const noGrant = createEtsyReceiptProvider(value.config, { fetch: value.transport }).session("424242.order-test-access", context); const before = value.calls.length; await assert.rejects(noGrant.getReceipt("71001"), safeError("forbidden")); assert.equal(value.calls.length, before);
  let allowed = true; const session = createEtsyReceiptProvider(value.config, { fetch: value.transport }).session("424242.order-test-access", context, { grantedScopes: scopes, beforeRequest: async () => { if (!allowed) throw new Error("Current owner authority removed"); } }); await session.listReceipts(window); allowed = false; const calls = value.calls.length; await assert.rejects(session.getReceipt("71001"), /Current owner authority removed/u); assert.equal(value.calls.length, calls);
  value.raw('{"count":2,"results":[]}'); await assert.rejects(value.session().listReceipts(window), safeError("invalid_response"));
});

test("rate limits, transient failures, denied credentials, timeouts and missing receipts retain safe distinctions", async () => {
  const value = fixture(); value.fail(429); await assert.rejects(value.session().getReceipt("71001"), (error) => { assert.ok(error instanceof EtsyProviderError); assert.equal(error.kind, "transient"); assert.equal(error.retryAfterSeconds, 17); return true; });
  value.fail(500); await assert.rejects(value.session().getReceipt("71001"), safeError("transient")); value.fail(401); await assert.rejects(value.session().getReceipt("71001"), safeError("unauthorized")); value.fail(403); await assert.rejects(value.session().getReceipt("71001"), safeError("forbidden")); value.fail(0); assert.equal(await value.session().getReceipt("99999"), null);
  value.raw(personal); await assert.rejects(value.session().getReceipt("71001"), safeError("invalid_response"));
  const stalled = fixture(); stalled.hang(); await assert.rejects(stalled.session().getReceipt("71001"), safeError("transient"));
});

test("receipt Retry-After honours multi-day numeric and HTTP-date delays without capping", async () => {
  const value = fixture(); value.fail(429, "172800");
  await assert.rejects(value.session().getReceipt("71001"), (error) => { assert.ok(error instanceof EtsyProviderError); assert.equal(error.kind, "transient"); assert.equal(error.retryAfterSeconds, 172800); return true; });
  value.fail(429, new Date(Date.now() + 172_800_000).toUTCString());
  await assert.rejects(value.session().getReceipt("71001"), (error) => { assert.ok(error instanceof EtsyProviderError); assert.equal(error.kind, "transient"); assert.ok(error.retryAfterSeconds !== null && error.retryAfterSeconds >= 172799 && error.retryAfterSeconds <= 172800); return true; });
  value.fail(429, "8640000000000"); await assert.rejects(value.session().getReceipt("71001"), safeError("invalid_response"));
});

test("receipt consent is optional, preserves existing scopes and rejects unrequested OAuth authority", async () => {
  const config = configuration(); config.deployment.approvedScopes = ["shops_r", "listings_r", "listings_w", "transactions_r"];
  assert.deepEqual(etsyConsentScopes(config), ["shops_r", "listings_r", "listings_w"]);
  assert.deepEqual(new Set(etsyReceiptConsentScopes(config, ["shops_r", "listings_r", "listings_w"])), new Set(config.deployment.approvedScopes));
  let returnedScope = "shops_r transactions_r";
  const provider = createEtsyProvider(config, { fetch: async () => Response.json({ access_token: "424242.fixture-access", refresh_token: "424242.fixture-refresh", expires_in: 3600, token_type: "Bearer", scope: returnedScope }) });
  await assert.rejects(provider.exchange({ code: "fixture-code", codeVerifier: "v".repeat(43), scopes: ["shops_r"] }), safeError("forbidden"));
  returnedScope = "shops_r transactions_r transactions_w"; await assert.rejects(provider.exchange({ code: "fixture-code", codeVerifier: "v".repeat(43), scopes }), safeError("forbidden"));
  returnedScope = "shops_r transactions_r"; const token = await provider.exchange({ code: "fixture-code", codeVerifier: "v".repeat(43), scopes }); assert.deepEqual(token.scopes, scopes);
});

test("real receipt connection retains prior grants, refreshes safely and enforces current owner leases", async (t) => {
  const database = await createTestDatabase(); let clock = Date.now(), serial = 0, pending: string[] = [], returnedScopes: string[] | undefined, omitScope = false, orderFailure = 0;
  try {
    const actors = await listingEditorActors(database, "https://doodlefleet.example.test", randomUUID()), { owner, operator, workspace, shopA } = actors, base = await etsyImportConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, rows: [], now: () => new Date(clock) }), config = base.configuration;
    config.deployment.approvedScopes = ["shops_r", "listings_r", "listings_w", "transactions_r"];
    const issued = new Set<string>(), orderCalls: string[] = [];
    const transport: typeof fetch = async (input, init = {}) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/oauth/token")) { const access = "424242.receipt-connection-access-" + (++serial); issued.add(access); return Response.json({ access_token: access, refresh_token: "424242.receipt-connection-refresh-" + serial, expires_in: 3600, token_type: "Bearer", ...(omitScope ? {} : { scope: (returnedScopes ?? pending).join(" ") }) }); }
      assert.equal(init.method, "GET"); const token = new Headers(init.headers).get("authorization")?.replace(/^Bearer /u, "");
      if (!token || !issued.has(token)) return base.transport(input, init);
      if (url.pathname.endsWith("/users/me")) return Response.json({ user_id: 424242, shop_id: Number(base.externalShopId) });
      if (url.pathname === "/v3/application/shops/" + base.externalShopId) return Response.json({ user_id: 424242, shop_id: Number(base.externalShopId), shop_name: base.externalShopName });
      orderCalls.push(url.pathname); if (orderFailure) return new Response(personal, { status: orderFailure });
      const receipt = rawReceipt(); if (url.pathname.endsWith("/transactions")) return Response.json({ count: receipt.transactions.length, results: receipt.transactions });
      if (url.pathname.endsWith("/receipts")) return Response.json({ count: 1, results: [receipt] });
      return Response.json(receipt);
    };
    const connection = createEtsyConnectionService({ database: database.prisma, configuration: config, provider: createEtsyProvider(config, { fetch: transport }), receiptProvider: createEtsyReceiptProvider(config, { fetch: transport }), crypto: createEtsyCrypto(config.encryptionKey), now: () => new Date(clock) });
    const actorSession = await database.prisma.session.findFirstOrThrow({ where: { userId: owner.id } });
    async function consent(receipts: boolean, complete = true) {
      const started = receipts ? await connection.startReceiptConsent(owner, workspace.id, shopA.id, actorSession.id) : await connection.start(owner, workspace.id, shopA.id, actorSession.id), url = new URL(started.authorizationUrl); pending = url.searchParams.get("scope")!.split(" ");
      if (!complete) return { started, state: url.searchParams.get("state")!, callback: null };
      const callback = await connection.callback(owner, actorSession.id, { state: url.searchParams.get("state"), code: "fixture-consent-code" });
      if (callback.outcome === "confirmation_required") await connection.confirm(owner, workspace.id, shopA.id, actorSession.id, { attemptId: started.attemptId });
      return { started, state: url.searchParams.get("state")!, callback };
    }
    await t.test("normal consent does not request transactions_r, app approval alone grants nothing", async () => {
      await consent(false); assert.equal(pending.includes("transactions_r"), false); await connection.assertPublishAllowed(owner, workspace.id, shopA.id); await assert.rejects(connection.assertReceiptReadAllowed(owner, workspace.id, shopA.id), (error) => error instanceof WorkspaceAccessError && error.status === 409); assert.equal((await connection.get(owner, workspace.id, shopA.id)).ordersAccess.granted, false);
    });
    await t.test("failed or malicious additional consent retains the working connection and prior listing grants", async () => {
      const before = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shopA.id } }); const canceled = await consent(true, false); assert.ok(pending.includes("listings_w")); assert.ok(pending.includes("transactions_r")); await connection.callback(owner, actorSession.id, { state: canceled.state, error: "access_denied" }); await connection.assertPublishAllowed(owner, workspace.id, shopA.id); const retained = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shopA.id } }); assert.equal(retained.encryptedTokens, before.encryptedTokens); assert.equal(retained.status, "connected");
      returnedScopes = [...pending, "transactions_w"]; assert.equal((await consent(true)).callback?.outcome, "failed"); returnedScopes = undefined; await connection.assertPublishAllowed(owner, workspace.id, shopA.id); assert.equal((await connection.get(owner, workspace.id, shopA.id)).ordersAccess.granted, false);
    });
    await t.test("explicit order reads retain all current grants and reject delegated or stale authority", async () => {
      const earlier = await connection.assertPublishAllowed(owner, workspace.id, shopA.id); assert.equal((await consent(true)).callback?.outcome, "confirmation_required"); assert.deepEqual(new Set(pending), new Set(config.deployment.approvedScopes)); const current = await connection.assertReceiptReadAllowed(owner, workspace.id, shopA.id); await assert.rejects(connection.withReceiptSession(owner, workspace.id, shopA.id, earlier, (session) => session.listReceipts(window)), (error) => error instanceof WorkspaceAccessError && error.status === 409); await assert.rejects(connection.assertReceiptReadAllowed(operator, workspace.id, shopA.id), (error) => error instanceof WorkspaceAccessError && error.status === 403); assert.equal((await connection.withReceiptSession(owner, workspace.id, shopA.id, current, (session) => session.getReceipt("71001")))?.transactions.length, 2); await connection.assertPublishAllowed(owner, workspace.id, shopA.id);
    });
    await t.test("omitted refresh scope inherits the actual grant, reduced receipt scope preserves listing access", async () => {
      let current = await connection.assertReceiptReadAllowed(owner, workspace.id, shopA.id); clock += 3_601_000; omitScope = true; await connection.withReceiptSession(owner, workspace.id, shopA.id, current, (session) => session.listReceipts(window)); omitScope = false; assert.equal((await connection.get(owner, workspace.id, shopA.id)).ordersAccess.granted, true);
      clock += 3_601_000; returnedScopes = ["shops_r", "listings_r", "listings_w"]; current = await connection.assertReceiptReadAllowed(owner, workspace.id, shopA.id); await assert.rejects(connection.withReceiptSession(owner, workspace.id, shopA.id, current, (session) => session.listReceipts(window)), (error) => error instanceof WorkspaceAccessError && error.status === 409); returnedScopes = undefined; await connection.assertPublishAllowed(owner, workspace.id, shopA.id); assert.equal((await connection.get(owner, workspace.id, shopA.id)).ordersAccess.granted, false); await consent(true);
    });
    await t.test("guarded expired read leases recover and trusted worker errors survive the shared wrapper", async () => {
      const current = await connection.assertReceiptReadAllowed(owner, workspace.id, shopA.id); await database.prisma.etsyShopConnection.update({ where: { shopId: shopA.id }, data: { operationId: randomUUID(), operationExpiresAt: new Date(clock - 1) } }); await assert.rejects(connection.withReceiptSession(owner, workspace.id, shopA.id, current, (session) => session.listReceipts(window)), (error) => error instanceof WorkspaceAccessError && error.status === 409); let checks = 0; await connection.withReceiptSession(owner, workspace.id, shopA.id, current, (session) => session.listReceipts(window), async () => { checks++; }); assert.ok(checks >= 2); assert.ok(await database.prisma.etsyConnectionEvent.findFirst({ where: { shopId: shopA.id, event: "receipts_lease_reclaimed" } })); const domain = new Error("Fixture durable receipt checkpoint must remain distinct"); await assert.rejects(connection.withReceiptSession(owner, workspace.id, shopA.id, current, async () => { throw domain; }), (error) => error === domain);
    });
    await t.test("confirmed order HTTP401 pauses credentials; HTTP403 preserves other valid capabilities", async () => {
      let current = await connection.assertReceiptReadAllowed(owner, workspace.id, shopA.id); orderFailure = 403; await assert.rejects(connection.withReceiptSession(owner, workspace.id, shopA.id, current, (session) => session.listReceipts(window)), safeError("forbidden")); assert.equal((await connection.get(owner, workspace.id, shopA.id)).connection.status, "connected"); assert.equal((await connection.get(owner, workspace.id, shopA.id)).ordersAccess.status, "reconnect_required"); await connection.assertPublishAllowed(owner, workspace.id, shopA.id); orderFailure = 401; current = await connection.assertReceiptReadAllowed(owner, workspace.id, shopA.id); await assert.rejects(connection.withReceiptSession(owner, workspace.id, shopA.id, current, (session) => session.listReceipts(window)), safeError("unauthorized")); const stored = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shopA.id } }); assert.equal(stored.status, "reconnect_required"); assert.equal(stored.encryptedTokens, null); assert.ok(orderCalls.length > 0);
    });
  } finally { await database.close(); }
});
