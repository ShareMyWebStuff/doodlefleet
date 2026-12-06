import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { etsyConsentScopes, etsyDispatchConsentScopes, etsyShipmentEndpointApproval, etsyShipmentConfigurationIssue, readEtsyConfiguration, type EtsyConfiguration } from "../lib/etsy/config";
import { createEtsyShipmentProvider, ETSY_SHIPMENT_CAPABILITIES, EtsyShipmentError, normalizeEtsyShipmentCarrier, validateEtsyShipmentInput } from "../lib/etsy/shipment-provider";
import { EtsyProviderError } from "../lib/etsy/provider";
import type { EtsyReceiptContext } from "../lib/etsy/receipt-provider";
import { createPrintShrimpOrderProvider, PrintShrimpOrderError } from "../lib/supplier-orders/provider";

const scopes = ["shops_r", "transactions_r", "transactions_w"], accessToken = "424242.PRIVATE_SHIPMENT_ACCESS", secret = "PRIVATE_SHIPMENT_APP_SECRET", buyer = "PRIVATE_BUYER_DETAILS";
const context: EtsyReceiptContext = { shopId: "local-shop", shopName: "CosyHousePrints", externalShopId: "10101", externalShopName: "CosyHousePrints", etsyUserId: "424242", generation: 1, connectionId: randomUUID() };
function configuration(): EtsyConfiguration { return { clientId: "fixture-shipment-key", sharedSecret: secret, redirectUri: "https://doodlefleet.example.test/api/etsy/callback", encryptionKey: Buffer.alloc(32, 7).toString("base64"), deployment: { accessLevel: "commercial", approvalReference: "Fixture commercial approval only", approvedAt: "2026-11-20", approvedScopes: [...scopes], allowedUserIds: [], allowedEtsyUserIds: [], shipmentEndpointApproval: { reference: "Fixture explicit restricted endpoint approval", approvedAt: "2026-11-20" } } }; }
function rawReceipt() { return { receipt_id: 71001, seller_user_id: 424242, shop_id: 10101, status: "paid", is_paid: true, is_shipped: true, updated_timestamp: 1796290000, shipments: [{ receipt_shipping_id: 72001, shipment_notification_timestamp: 1796290000, carrier_name: "royal-mail", tracking_code: "AB123456789GB" }], buyer_email: buyer, first_line: buyer, formatted_address: buyer }; }
function rawLines() { return { count: 2, results: [{ transaction_id: 81001, receipt_id: 71001, seller_user_id: 424242, quantity: 2, is_digital: false, shipped_timestamp: 1796290000 }, { transaction_id: 81002, receipt_id: 71001, seller_user_id: 424242, quantity: 1, is_digital: true, shipped_timestamp: 0 }] }; }
function fixture(config = configuration()) {
  const calls: { url: string; init: RequestInit }[] = []; let receipt: unknown = rawReceipt(), lines: unknown = rawLines();
  const fetch: typeof globalThis.fetch = async (input, init = {}) => { const url = String(input); calls.push({ url, init }); return Response.json(url.includes("/transactions?") ? lines : receipt); };
  return { config, calls, fetch, session: (hooks: { beforeRequest?: () => Promise<void>; grantedScopes?: readonly string[] } = { grantedScopes: scopes }) => createEtsyShipmentProvider(config, { fetch }).session(accessToken, context, hooks), receipt(value: unknown) { receipt = value; }, lines(value: unknown) { lines = value; } };
}
const shipmentError = (kind: string) => (error: unknown) => error instanceof EtsyShipmentError && error.kind === kind && !String(error).includes(secret) && !String(error).includes(buyer);
const providerError = (kind: string) => (error: unknown) => error instanceof EtsyProviderError && error.kind === kind;

test("PP035 shipment writes require separate endpoint approval and explicit order-write consent; ordinary consent remains unchanged", async () => {
  const config = configuration(); assert.deepEqual(etsyConsentScopes(config), ["shops_r"]); assert.ok(etsyDispatchConsentScopes(config).includes("transactions_w"));
  const off = structuredClone(config); delete off.deployment.shipmentEndpointApproval;
  assert.equal(etsyShipmentEndpointApproval(off).approved, false); assert.match(etsyShipmentConfigurationIssue(off)!, /separately approve/u); assert.throws(() => etsyDispatchConsentScopes(off));
  const value = fixture(off); assert.equal((await value.session().getReceiptShipmentEvidence("71001"))?.receiptId, "71001"); const before = value.calls.length; await assert.rejects(value.session().createShipment("71001", { carrier: "Royal Mail", tracking: "AB123456789GB" }), shipmentError("permission")); assert.equal(value.calls.length, before);
  const readonly = fixture(); await assert.rejects(readonly.session({ grantedScopes: ["shops_r", "transactions_r"] }).createShipment("71001", { carrier: "royal-mail", tracking: "AB123456789GB" }), shipmentError("permission")); assert.equal(readonly.calls.length, 0);
  const env = readEtsyConfiguration({}); assert.equal(etsyShipmentEndpointApproval(env).approved, false);
});

test("PP035 documented receipt readback is exact, complete and excludes private buyer details", async () => {
  const value = fixture(), result = await value.session().getReceiptShipmentEvidence("71001"); assert.ok(result);
  assert.deepEqual(result.shipments, [{ shipmentId: "72001", notificationTimestamp: 1796290000, carrier: "royal-mail", tracking: "AB123456789GB" }]); assert.equal(result.transactions[0].quantity, 2); assert.equal(result.transactions[1].isDigital, true); assert.equal(result.transactions[1].shippedTimestamp, null); assert.ok(!JSON.stringify(result).includes(buyer));
  assert.deepEqual(value.calls.map((call) => [call.init.method, new URL(call.url).pathname]), [["GET", "/v3/application/shops/10101/receipts/71001"], ["GET", "/v3/application/shops/10101/receipts/71001/transactions"]]); assert.ok(value.calls.every((call) => new URL(call.url).searchParams.get("legacy") === "false"));
});

test("PP035 shipment creation has a separate final fence and sends only documented whole-receipt fields", async () => {
  const value = fixture(), phases: string[] = [], result = await value.session({ grantedScopes: scopes, beforeRequest: async () => { phases.push("current_authority"); } }).createShipment("71001", { carrier: "Royal Mail", tracking: "AB123456789GB" }, { beforeSend: async () => { phases.push("durable_send_fence"); assert.equal(value.calls.length, 0); } });
  assert.equal(result.isShipped, true); assert.equal(result.shipments[0].shipmentId, "72001"); assert.deepEqual(phases, ["current_authority", "durable_send_fence", "current_authority"]);
  const sent = value.calls[0]; assert.equal(sent.url, "https://api.etsy.com/v3/application/shops/10101/receipts/71001/tracking?legacy=false"); assert.equal(sent.init.method, "POST"); assert.equal(new Headers(sent.init.headers).get("x-api-key"), value.config.clientId + ":" + secret); assert.equal(new Headers(sent.init.headers).get("authorization"), "Bearer " + accessToken); assert.equal(new Headers(sent.init.headers).get("idempotency-key"), null); assert.equal(sent.init.cache, "no-store"); assert.equal(sent.init.redirect, "error");
  assert.deepEqual(JSON.parse(String(sent.init.body)), { carrier_name: "royal-mail", tracking_code: "AB123456789GB", send_bcc: false }); assert.deepEqual(ETSY_SHIPMENT_CAPABILITIES, { scope: "whole_receipt", splitQuantities: false, buyerNotification: "each_successful_post", idempotencyKey: false, confirmsDelivery: false });
});

test("PP035 receipt/transaction identity, count and shipment ID conflicts fail closed", async () => {
  for (const bad of [{ ...rawReceipt(), receipt_id: 71002 }, { ...rawReceipt(), seller_user_id: 424243 }, { ...rawReceipt(), shop_id: 10102 }, { ...rawReceipt(), shipments: [...rawReceipt().shipments, ...rawReceipt().shipments] }]) { const value = fixture(); value.receipt(bad); await assert.rejects(value.session().getReceiptShipmentEvidence("71001"), providerError("invalid_response")); }
  for (const bad of [{ ...rawLines(), count: 3 }, { count: 1, results: [{ ...rawLines().results[0], receipt_id: 71002 }] }, { count: 1, results: [{ ...rawLines().results[0], quantity: 0 }] }, { count: 1, results: [{ ...rawLines().results[0], quantity: 1.5 }] }]) { const value = fixture(); value.lines(bad); await assert.rejects(value.session().getReceiptShipmentEvidence("71001"), providerError("invalid_response")); }
});

test("PP035 tracking validation cannot smuggle line selectors, unverified carriers or multiple tracking codes into a write", async () => {
  assert.equal(normalizeEtsyShipmentCarrier("Royal Mail"), "royal-mail"); assert.equal(normalizeEtsyShipmentCarrier("Unknown brand"), null); assert.deepEqual(validateEtsyShipmentInput({ carrier: "other", tracking: "AB123456789GB" }), { carrier: "other", tracking: "AB123456789GB" });
  for (const bad of [{ carrier: "Unknown brand", tracking: "AB123" }, { carrier: "Royal Mail", tracking: "AB123,CD456" }, { carrier: "Royal Mail", tracking: "AB123", transactionIds: ["81001"] }, { carrier: "Royal Mail", tracking: "" }]) { const value = fixture(); await assert.rejects(value.session().createShipment("71001", bad), shipmentError("validation")); assert.equal(value.calls.length, 0); }
});

test("PP035 uncertain shipment writes retain outcome_unknown rather than authorise blind replay", async () => {
  for (const fetch of [async () => { throw new Error(buyer + secret); }, async () => new Response(buyer, { status: 500 }), async () => Response.json({ ...rawReceipt(), receipt_id: 71002 }), async () => Response.json({ ...rawReceipt(), shipments: [] }), async () => new Response("invalid provider JSON"), async () => new Promise<Response>(() => {})] satisfies (typeof globalThis.fetch)[]) { const provider = createEtsyShipmentProvider(configuration(), { fetch, timeoutMs: 10 }); await assert.rejects(provider.session(accessToken, context, { grantedScopes: scopes }).createShipment("71001", { carrier: "Royal Mail", tracking: "AB123456789GB" }), shipmentError("outcome_unknown")); }
});

test("PP035 missing receipts, rate limits and credential loss remain distinct without leaking provider bodies", async () => {
  const session = (status: number) => createEtsyShipmentProvider(configuration(), { fetch: async () => new Response(buyer + secret, { status, headers: { "retry-after": "17" } }) }).session(accessToken, context, { grantedScopes: scopes });
  assert.equal(await session(404).getReceiptShipmentEvidence("71001"), null); await assert.rejects(session(401).getReceiptShipmentEvidence("71001"), providerError("unauthorized")); await assert.rejects(session(403).getReceiptShipmentEvidence("71001"), shipmentError("permission")); await assert.rejects(session(429).getReceiptShipmentEvidence("71001"), (error) => shipmentError("retryable")(error) && (error as EtsyShipmentError).retryAfterSeconds === 17);
  await assert.rejects(createEtsyShipmentProvider(configuration(), { maximumResponseBytes: 100, fetch: async () => Response.json(rawReceipt()) }).session(accessToken, context, { grantedScopes: scopes }).getReceiptShipmentEvidence("71001"), providerError("invalid_response"));
  await assert.rejects(createEtsyShipmentProvider(configuration(), { fetch: async () => new Response("", { status: 429, headers: { "retry-after": "172800" } }) }).session(accessToken, context, { grantedScopes: scopes }).getReceiptShipmentEvidence("71001"), (error) => error instanceof EtsyShipmentError && error.retryAfterSeconds === 172800);
});

test("PP035 int64 shipment IDs retain their exact source lexemes and the verified session context cannot be changed", async () => {
  const value = fixture(), session = value.session(); assert.throws(() => { session.context.externalShopId = "10102"; }, TypeError);
  const id = "9007199254740993", large = JSON.stringify(rawReceipt()).replace('"receipt_shipping_id":72001', '"receipt_shipping_id":' + id), provider = createEtsyShipmentProvider(configuration(), { fetch: async (input) => String(input).includes("/transactions?") ? Response.json(rawLines()) : new Response(large, { headers: { "content-type": "application/json" } }) });
  const result = await provider.session(accessToken, context, { grantedScopes: scopes }).getReceiptShipmentEvidence("71001"); assert.equal(result?.shipments[0].shipmentId, id);
});

test("PP035 a revoked authority or failed durable fence prevents every shipment write", async () => {
  const value = fixture(), revoked = new Error("Current grant revoked"); let fences = 0;
  await assert.rejects(value.session({ grantedScopes: scopes, beforeRequest: async () => { throw revoked; } }).createShipment("71001", { carrier: "Royal Mail", tracking: "AB123456789GB" }, { beforeSend: async () => { fences += 1; } }), (error) => error === revoked); assert.equal(fences, 0); assert.equal(value.calls.length, 0);
  await assert.rejects(value.session().createShipment("71001", { carrier: "Royal Mail", tracking: "AB123456789GB" }, { beforeSend: async () => { fences += 1; throw revoked; } }), (error) => error === revoked); assert.equal(fences, 1); assert.equal(value.calls.length, 0);
});

test("PP035 PrintShrimp Paid, production, label and completed flags never prove dispatch or delivery", async () => {
  const supplierId = randomUUID(), reference = "PP035-EXACT-REFERENCE";
  function raw(status: string, paid: boolean, tracking: string | null = "AB123456789GB", carrier: string | null = "Royal Mail") { return { success: true, order: { order_id: supplierId, external_order_number: reference, status, paid, tracking, tracking_courier: carrier, completed: true, created_at: "2026-12-03T10:00:00Z", items: [{ id: randomUUID(), size: "A4", type: "Print", paper_type: "Matte", sku: null }] } }; }
  for (const status of ["Pending", "Paid", "In Production", "Label created", "Delivered", "Reshipping", "Cancelled"]) { const result = await createPrintShrimpOrderProvider({ fetch: async () => Response.json(raw(status, true)) }).session("psk_live_" + "T".repeat(32)).lookup({ orderId: supplierId, externalReference: reference }); assert.ok(result); assert.notEqual(result.dispatch, "confirmed"); assert.equal(result.deliveredAt, null); assert.equal(result.sourceStatus, status); assert.equal(result.parcelScope, "order_only"); }
  const valid = await createPrintShrimpOrderProvider({ fetch: async () => Response.json(raw("Shipped", true)) }).session("psk_live_" + "T".repeat(32)).lookup({ orderId: supplierId, externalReference: reference }); assert.equal(valid?.dispatch, "confirmed"); assert.deepEqual(valid?.tracking, { number: "AB123456789GB", carrier: "Royal Mail" }); assert.equal(valid?.deliveredAt, null);
  const unpaid = await createPrintShrimpOrderProvider({ fetch: async () => Response.json(raw("Shipped", false)) }).session("psk_live_" + "T".repeat(32)).lookup({ orderId: supplierId, externalReference: reference }); assert.equal(unpaid?.dispatch, "unknown");
  for (const [number, carrier] of [["AB123,CD456", "Royal Mail"], ["AB123", null], [null, "Royal Mail"]]) await assert.rejects(createPrintShrimpOrderProvider({ fetch: async () => Response.json(raw("Shipped", true, number, carrier)) }).session("psk_live_" + "T".repeat(32)).lookup({ orderId: supplierId, externalReference: reference }), (error) => error instanceof PrintShrimpOrderError && error.kind === "invalid_response");
});
