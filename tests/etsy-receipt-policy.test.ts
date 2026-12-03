import assert from "node:assert/strict";
import test from "node:test";
import { externalReceiptId, moneyRecord, EtsyReceiptValidationError } from "../lib/etsy-receipts/policy";

test("PP031 keeps exact rational purchase money, including zero and values beyond floating-point precision", () => {
  assert.deepEqual(moneyRecord({ amount: "5800", divisor: 100, currency: "GBP" }), { amount: "5800", divisor: 100, currency: "GBP", decimal: "58" });
  assert.equal(moneyRecord({ amount: "0", divisor: 100, currency: "GBP" })?.decimal, "0"); assert.equal(moneyRecord(null), null);
  assert.equal(moneyRecord({ amount: "9007199254740993", divisor: 100, currency: "GBP" })?.decimal, "90071992547409.93");
  assert.equal(moneyRecord({ amount: "-125", divisor: 100, currency: "GBP" })?.decimal, "-1.25");
  assert.equal(moneyRecord({ amount: "1", divisor: 3, currency: "GBP" })?.decimal, "1/3");
});

test("PP031 receipt identity remains an exact positive provider identifier", () => {
  assert.equal(externalReceiptId("32100001"), "32100001"); assert.equal(externalReceiptId("9223372036854775807"), "9223372036854775807");
  for (const value of [0, 32100001, "0", "-1", " 32100001", "032100001", "1.5", "1e3", "9223372036854775808", "<script>"]) assert.throws(() => externalReceiptId(value), EtsyReceiptValidationError);
});
