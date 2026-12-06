import assert from "node:assert/strict";
import test from "node:test";
import type { EtsyConfiguration } from "../lib/etsy/config";
import { createEtsyOrderDetailsProvider } from "../lib/etsy/order-details-provider";
import { createEtsyReceiptProvider, type EtsyReceiptContext } from "../lib/etsy/receipt-provider";
import { EtsyProviderError } from "../lib/etsy/provider";
import { PERSONALISATION_FONTS, type PersonalisationField } from "../lib/personalisation/text";
import { validatePersonalisationWording } from "../lib/personalisation/renderer";
import type { PersonalisationSnapshot } from "../lib/personalisation/policy";

const context: EtsyReceiptContext = { shopId: "local", shopName: "Local", externalShopId: "10101", externalShopName: "CosyHousePrints", etsyUserId: "424242", generation: 1, connectionId: "connected" };
const config: EtsyConfiguration = { clientId: "details-test", sharedSecret: "private-key", redirectUri: "https://doodlefleet.example.test/api/etsy/callback", encryptionKey: Buffer.alloc(32, 9).toString("base64"), deployment: { accessLevel: "commercial", approvalReference: "fixture", approvedAt: "2026-12-03", approvedScopes: ["shops_r", "transactions_r"], allowedEtsyUserIds: [], allowedUserIds: [] } };
const scopes = ["shops_r", "transactions_r"], buyer = "PRIVATE_NURSERY_NAME", email = "NEVER_CAPTURE_BUYER_EMAIL";
type RawVariation = { property_id: number; value_id: number | null; formatted_name: string; formatted_value: string; question_id: number | null; mime_type?: string | null };
function fixture() {
  const money = { amount: 2000, divisor: 100, currency_code: "GBP" };
  let lines = [{ receipt_id: "71001", transaction_id: "81001", seller_user_id: "424242", listing_id: "61001", product_id: "6100101", sku: "KINGFISHER", title: "Nursery print", quantity: 1, is_digital: false, create_timestamp: 1796284800, price: money, variations: [{ property_id: 513, value_id: 701, formatted_name: "Size", formatted_value: "A4", question_id: null }, { property_id: -1, value_id: null, formatted_name: "Name", formatted_value: buyer, question_id: 99, mime_type: null }] as RawVariation[], product_data: [] }];
  const row: Record<string, unknown> = { receipt_id: "71001", seller_user_id: "424242", status: "paid", is_paid: true, is_shipped: false, create_timestamp: 1796284800, update_timestamp: 1796284900, name: "Merchant customer", first_line: "1 Nursery Lane", second_line: null, city: "York", state: null, zip: "YO1 1AA", country_iso: "GB", is_gift: true, gift_message: "Happy birthday", gift_sender: "Aunt", buyer_email: email, message_from_buyer: email, payment_email: email, refunds: [] };
  const calls: string[] = []; let count: number | null = null, failure = 0;
  const transport: typeof fetch = async (input, init) => { const url = new URL(String(input)); calls.push(`${init?.method} ${url.pathname}`); assert.equal(init?.method, "GET"); if (failure) return new Response(email, { status: failure, headers: { "Retry-After": "172800" } }); return Response.json(url.pathname.endsWith("/transactions") ? { count: count ?? lines.length, results: lines } : row); };
  return { row, calls, transport, session: () => createEtsyOrderDetailsProvider(config, { fetch: transport }).session("424242.details-access", context, { grantedScopes: scopes }), setLines(value: typeof lines) { lines = value; }, setCount(value: number) { count = value; }, fail(status: number) { failure = status; }, lines: () => lines };
}
const safe = (kind: string) => (error: unknown) => { assert.ok(error instanceof EtsyProviderError); assert.equal(error.kind, kind); assert.equal(error.message.includes(email), false); return true; };

test("private details intake captures only needed address, gift and explicit question wording", async () => {
  const value = fixture(), details = await value.session().getBuyerDetails("71001"); assert.ok(details);
  assert.equal(details.addressAvailability, "available"); assert.equal(details.address.firstLine, "1 Nursery Lane"); assert.equal(details.gift.message, "Happy birthday");
  assert.deepEqual(details.transactions[0].personalisation, [{ questionId: "99", label: "Name", value: buyer }]); assert.equal(JSON.stringify(details).includes(email), false); assert.equal(value.calls.length, 2);
  const ordinary = await createEtsyReceiptProvider(config, { fetch: value.transport }).session("424242.details-access", context, { grantedScopes: scopes }).getReceipt("71001");
  assert.ok(ordinary); assert.equal(JSON.stringify(ordinary).includes(buyer), false); assert.equal(JSON.stringify(ordinary).includes("Nursery Lane"), false); assert.deepEqual(ordinary.transactions[0].variations.map((field) => field.formattedName), ["Size"]);
});

test("withheld postal data stays unknown and partial address remains available for completeness checking", async () => {
  const value = fixture(); for (const key of ["first_line", "second_line", "city", "state", "zip"]) value.row[key] = null;
  assert.equal((await value.session().getBuyerDetails("71001"))?.addressAvailability, "unknown"); value.row.first_line = "Partial address"; assert.equal((await value.session().getBuyerDetails("71001"))?.addressAvailability, "available");
});

test("legacy property-54 answers stay private while ordinary signed question sentinels remain usable", async () => {
  const value = fixture(), line = value.lines()[0];
  line.variations[0].question_id = -1; line.variations[1].property_id = 54; line.variations[1].question_id = null;
  line.variations.push({ property_id: 54, value_id: null, formatted_name: "Second question", formatted_value: "Separate answer", question_id: null });
  line.product_data.push({ property_id: 54, property_name: "Buyer wording", value_ids: [], values: [buyer] } as never);
  const details = await value.session().getBuyerDetails("71001"); assert.deepEqual(details?.transactions[0].personalisation.map((field) => field.questionId), [null, null]);
  const receipt = await createEtsyReceiptProvider(config, { fetch: value.transport }).session("424242.details-access", context, { grantedScopes: scopes }).getReceipt("71001");
  assert.deepEqual(receipt?.transactions[0].variations.map((field) => [field.propertyId, field.questionId]), [["513", "-1"]]); assert.equal(JSON.stringify(receipt).includes(buyer), false);
});

test("upload questions are not fetched or mistaken for printable text; multiple questions remain distinct", async () => {
  const value = fixture(), line = value.lines()[0]; line.variations.push({ property_id: -1, value_id: null, formatted_name: "Photo", formatted_value: "https://untrusted.example/file", question_id: 100, mime_type: "image/png" }); line.variations.push({ property_id: -1, value_id: null, formatted_name: "Date", formatted_value: "2026", question_id: 101, mime_type: null });
  const details = await value.session().getBuyerDetails("71001"); assert.deepEqual(details?.transactions[0].personalisation.map((field) => field.questionId), ["99", "101"]); assert.ok(value.calls.every((call) => !call.includes("untrusted")));
});

test("details reject mismatched identities, truncated or duplicated transaction lists and lost current grant", async () => {
  const value = fixture(); value.row.seller_user_id = "999"; await assert.rejects(value.session().getBuyerDetails("71001"), safe("invalid_response")); value.row.seller_user_id = "424242";
  value.setCount(2); await assert.rejects(value.session().getBuyerDetails("71001"), safe("invalid_response")); value.setLines([value.lines()[0], value.lines()[0]]); await assert.rejects(value.session().getBuyerDetails("71001"), safe("invalid_response"));
  const calls = value.calls.length; await assert.rejects(createEtsyOrderDetailsProvider(config, { fetch: value.transport }).session("424242.details-access", context, { grantedScopes: ["shops_r"] }).getBuyerDetails("71001"), safe("forbidden")); assert.equal(value.calls.length, calls);
});

test("details redact provider diagnostics and preserve Retry-After", async () => {
  const value = fixture(); value.fail(429); await assert.rejects(value.session().getBuyerDetails("71001"), (error) => { assert.ok(error instanceof EtsyProviderError); assert.equal(error.retryAfterSeconds, 172800); assert.equal(error.message.includes(email), false); return true; });
  value.fail(403); await assert.rejects(value.session().getBuyerDetails("71001"), safe("forbidden"));
});

test("purchase wording uses the exact PP019 bundled glyph bounds, Unicode and overflow rules", async () => {
  const field: PersonalisationField = { id: "name", label: "Name", required: true, maxLength: 20, fontId: "geist", fontSize: 48, minFontSize: 24, color: "#000000", bounds: { x: 0, y: 0, width: 500, height: 150 }, align: "center", lineHeight: 1.2, overflow: "reject", multiline: true, sampleText: "Sample" };
  const snapshot = { field, print: { width: 600, height: 450 }, font: { id: "geist", sha256: PERSONALISATION_FONTS[0].sha256 } } as PersonalisationSnapshot;
  assert.equal((await validatePersonalisationWording(snapshot, "Élodie-Rose\nNursery")).valid, true); assert.equal((await validatePersonalisationWording(snapshot, "")).valid, false); assert.equal((await validatePersonalisationWording(snapshot, "W".repeat(21))).valid, false);
  const narrow = { ...snapshot, field: { ...field, bounds: { ...field.bounds, width: 50 } } }; assert.match((await validatePersonalisationWording(narrow, "WWWWWW")).issues.join(" "), /field allows/iu);
  assert.equal((await validatePersonalisationWording(snapshot, "漢")).valid, false); await assert.rejects(validatePersonalisationWording({ ...snapshot, font: { ...snapshot.font, sha256: "wrong" } }, "Name"), /font/iu);
});
