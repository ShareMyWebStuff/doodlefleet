import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createPrintShrimpOrderProvider, normalizePrintShrimpSpecification, PRINTSHRIMP_CREATE_ORDER_URL, PRINTSHRIMP_GET_ORDER_URL, PrintShrimpOrderError, validatePrintShrimpAddress, validatePrintShrimpOrderPayload, type PrintShrimpOrderErrorKind, type PrintShrimpOrderPayload } from "../lib/supplier-orders/provider";

const key = "psk_live_" + "T".repeat(32), reference = "PP034-fixture-reference", supplierId = randomUUID();
function payload(): PrintShrimpOrderPayload { return { external_order_number: reference, customerInfo: { name: "Fixture Buyer", address1: "1 Example Road", city: "London", zip: "SW1A 1AA", country: "GB", shipping: "standard" }, products: [{ size: "A4", type: "Print", paper_type: "Matte", image: { artwork_url: "https://doodlefleet.example.test/api/supplier-order-artwork/fixture/line?token=PRIVATE_ART_CAPABILITY" } }, { size: "A4", type: "Print", paper_type: "Matte", image: { artwork_url: "https://doodlefleet.example.test/api/supplier-order-artwork/fixture/line?token=PRIVATE_ART_CAPABILITY" } }] }; }
function remote(input: { paid?: boolean; status?: string; externalReference?: string; orderId?: string; create?: boolean } = {}) {
  return { success: true, order: { order_id: input.orderId ?? supplierId, external_order_number: input.externalReference ?? reference, status: input.status ?? "Pending", ...(!input.create ? { paid: input.paid ?? false } : {}), created_at: "2026-12-03T12:00:00Z", items: [0, 1].map(() => ({ id: randomUUID(), sku: null, size: "A4", type: "Print", paper_type: "Matte", variant: null, ...(input.create ? {} : { fulfillable: true }) })) } };
}
const is = (kind: PrintShrimpOrderErrorKind) => (error: unknown) => error instanceof PrintShrimpOrderError && error.kind === kind;

test("PP034 documented create expands copies without a quantity field and keeps credentials in the server header", async () => {
  const calls: { input: string; init: RequestInit }[] = [], provider = createPrintShrimpOrderProvider({ fetch: async (input, init = {}) => { calls.push({ input: String(input), init }); return Response.json(remote({ create: true }), { status: 201 }); } });
  const result = await provider.session(key).create(payload()); assert.equal(result.orderId, supplierId); assert.equal(result.payment, "unpaid"); assert.equal(result.status, "Pending"); assert.equal(result.items.length, 2);
  assert.equal(calls.length, 1); assert.equal(calls[0].input, PRINTSHRIMP_CREATE_ORDER_URL); assert.equal(calls[0].init.method, "POST"); assert.equal(new Headers(calls[0].init.headers).get("x-api-key"), key); assert.equal(calls[0].init.redirect, "error"); assert.equal(calls[0].init.cache, "no-store");
  const sent = JSON.parse(String(calls[0].init.body)); assert.equal(sent.external_order_number, reference); assert.equal(sent.products.length, 2); assert.ok(sent.products.every((item: Record<string, unknown>) => !("quantity" in item) && !("sku" in item))); assert.ok(!JSON.stringify(sent).includes(key));
});

test("PP034 exact-reference lookup includes unpaid Pending orders and payment refresh preserves the same supplier ID", async () => {
  const urls: string[] = []; let paid = false;
  const session = createPrintShrimpOrderProvider({ fetch: async (input, init = {}) => { assert.equal(init.method, "GET"); urls.push(String(input)); return Response.json(remote({ paid, status: paid ? "Paid" : "Pending" })); } }).session(key);
  const first = await session.lookup({ externalReference: reference }); assert.equal(first?.payment, "unpaid"); assert.equal(urls[0], PRINTSHRIMP_GET_ORDER_URL + "?external_order_number=" + reference);
  paid = true; const next = await session.lookup({ externalReference: reference, orderId: supplierId }); assert.equal(next?.payment, "paid"); assert.equal(next?.orderId, first?.orderId); assert.equal(urls[1], PRINTSHRIMP_GET_ORDER_URL + "?order_id=" + supplierId);
});

test("PP034 documented reference deduplication is classified for lookup instead of another create", async () => {
  const session = createPrintShrimpOrderProvider({ fetch: async () => Response.json({ error: `An order with external_order_number "${reference}" already exists.` }, { status: 400 }) }).session(key);
  await assert.rejects(session.create(payload()), is("already_exists"));
});

test("PP034 uncertain create responses remain uncertain and a lookup404 never claims a proven absent order", async () => {
  for (const response of [() => { throw new Error("PRIVATE_PROVIDER_DIAGNOSTIC"); }, () => Response.json({ error: "PRIVATE_BODY" }, { status: 500 }), () => new Response("private malformed", { status: 201 }), () => Response.json(remote({ externalReference: "OTHER_REFERENCE", create: true }), { status: 201 })]) {
    const session = createPrintShrimpOrderProvider({ fetch: async () => response() }).session(key); await assert.rejects(session.create(payload()), (error: unknown) => { assert.ok(is("outcome_unknown")(error)); assert.ok(!String(error).includes("PRIVATE")); assert.ok(!String(error).includes(key)); return true; });
  }
  assert.equal(await createPrintShrimpOrderProvider({ fetch: async () => new Response(null, { status: 404 }) }).session(key).lookup({ externalReference: reference }), null);
});

test("PP034 reads refuse the wrong reference or ID and do not confuse unknown supplier status with Etsy dispatch", async () => {
  for (const data of [remote({ externalReference: "OTHER_ORDER" }), remote({ orderId: randomUUID() }), { success: true, orders: [remote().order] }, { ...remote(), success: false }]) {
    const session = createPrintShrimpOrderProvider({ fetch: async () => Response.json(data) }).session(key); await assert.rejects(session.lookup({ externalReference: reference, orderId: supplierId }), is("invalid_response"));
  }
  const unknown = await createPrintShrimpOrderProvider({ fetch: async () => Response.json(remote({ status: "NEW_SUPPLIER_STATE", paid: true })) }).session(key).lookup({ externalReference: reference }); assert.equal(unknown?.status, "In Production"); assert.ok(!("etsyStatus" in unknown!));
});

test("PP034 address/specification rules are verified locally without a supplier request or silent address correction", () => {
  assert.deepEqual(normalizePrintShrimpSpecification({ size: "A4", frame: "Unframed", finish: "Matt" }), { size: "A4", type: "Print", paper_type: "Matte" });
  assert.deepEqual(normalizePrintShrimpSpecification({ size: "A3", frame: "light-oak", finish: "Matt" }), { size: "A3", type: "Frame", variant: "Oak" });
  for (const terms of [{ size: "A0", frame: "Oak", finish: "Matt" }, { size: "A4", frame: "Oak", finish: "Satin" }, { size: "unknown", frame: "Unframed", finish: "Matt" }, { size: "A4", frame: "Walnut", finish: "Matt" }, { size: "A4", frame: "Unframed", finish: null }]) assert.throws(() => normalizePrintShrimpSpecification(terms), is("rejected"));
  for (const changes of [{ country: "UK" }, { country: "JE" }, { city: "District1" }, { zip: "12345" }, { country: "US", zip: "90210" }, { country: "US", state: "CA", zip: "AB100" }, { country: "AU", state: "", zip: "3000" }, { address1: "a".repeat(61) }]) assert.throws(() => validatePrintShrimpAddress({ ...payload().customerInfo, ...changes }), is("rejected"));
  const us = validatePrintShrimpAddress({ ...payload().customerInfo, country: "US", zip: "90210", state: "CA" }); assert.equal(us.country, "US");
  for (const input of [{ ...payload(), products: [] }, { ...payload(), products: Array.from({ length: 51 }, () => payload().products[0]) }, { ...payload(), products: [{ ...payload().products[0], quantity: 2 }] }, { ...payload(), products: [{ ...payload().products[0], sku: "SAVED_SKU" }] }, { ...payload(), products: [{ ...payload().products[0], image: { artwork_url: "http://insecure.example.test/file" } }] }]) assert.throws(() => validatePrintShrimpOrderPayload(input), is("rejected"));
});

test("PP034 rate/credential failures stay distinct and reads/writes have bounded timeout/response handling", async () => {
  for (const [status, kind] of [[401, "unauthorized"], [403, "forbidden"], [429, "rate_limited"]] as const) {
    const session = createPrintShrimpOrderProvider({ fetch: async () => Response.json({ error: "PRIVATE_CREDENTIAL" }, { status }) }).session(key);
    await assert.rejects(session.create(payload()), is(kind)); await assert.rejects(session.lookup({ externalReference: reference }), is(kind));
  }
  const waiting = createPrintShrimpOrderProvider({ fetch: async () => new Promise<Response>(() => undefined), timeoutMs: 5 }).session(key);
  await assert.rejects(waiting.create(payload()), is("outcome_unknown")); await assert.rejects(waiting.lookup({ externalReference: reference }), is("transient"));
  const huge = createPrintShrimpOrderProvider({ fetch: async () => new Response("x".repeat(262_145)) }).session(key); await assert.rejects(huge.lookup({ externalReference: reference }), is("invalid_response"));
});

test("PP034 current-authority hook rejects a lost grant before making any supplier request", async () => {
  let calls = 0; const forbidden = new Error("Current authority was revoked");
  const session = createPrintShrimpOrderProvider({ fetch: async () => { calls++; return Response.json(remote({ create: true }), { status: 201 }); } }).session(key, { beforeRequest: async () => { throw forbidden; } });
  await assert.rejects(session.create(payload()), (error: unknown) => error === forbidden); await assert.rejects(session.lookup({ externalReference: reference }), (error: unknown) => error === forbidden); assert.equal(calls, 0);
});
