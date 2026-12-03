import assert from "node:assert/strict";
import test from "node:test";
import { refundBalance, refundMoneyMinor, refundObservation, OrderRefundError } from "../lib/order-refunds/policy";

test("refunds preserve exact rational receipt money and distinguish minor currency units", () => {
  assert.deepEqual(refundMoneyMinor({ amount: "4000", divisor: 100, currency: "GBP" }), { amountMinor: 4000, currency: "GBP", divisor: 100 });
  assert.equal(refundMoneyMinor({ amount: "2", divisor: 1, currency: "JPY" }).amountMinor, 2);
  assert.equal(refundMoneyMinor({ amount: "12345", divisor: 1000, currency: "BHD" }).amountMinor, 12345);
  assert.throws(() => refundMoneyMinor({ amount: "1", divisor: 3, currency: "GBP" }), OrderRefundError);
  assert.throws(() => refundMoneyMinor({ amount: "100", divisor: 100, currency: "USD" }, "GBP", 100), /currencies differ/u);
  assert.throws(() => refundMoneyMinor(null), /paid amount is missing/u);
  assert.throws(() => refundMoneyMinor({ amount: "100", divisor: 100, currency: "ZZZ" }), /supported ISO currency/u);
});

test("paid £40, confirmed £10 leaves £30 and separate reservations consume only available balance", () => {
  assert.deepEqual(refundBalance({ paidMinor: 4000, currency: "GBP", divisor: 100, confirmed: [1000], reservations: [], observedMinor: 0, matchedMinor: 0 }), { paidMinor: 4000, refundedMinor: 1000, reservedMinor: 0, externalUnmatchedMinor: 0, remainingMinor: 3000, availableMinor: 3000, currency: "GBP", divisor: 100, blockers: [] });
  const reserved = refundBalance({ paidMinor: 4000, currency: "GBP", divisor: 100, confirmed: [1000], reservations: [1500, 500], observedMinor: 0, matchedMinor: 0 });
  assert.equal(reserved.remainingMinor, 3000);
  assert.equal(reserved.availableMinor, 1000);
});

test("receipt snapshot replay is a multiset, not a provider refund identifier or additive total", () => {
  const a = { amount: { amount: "1000", divisor: 100, currency: "GBP" }, createdTimestamp: 1796299200, status: "completed" };
  const b = { amount: { amount: "500", divisor: 100, currency: "GBP" }, createdTimestamp: 1796299300, status: "pending" };
  const first = refundObservation([a, b], "GBP", 100), reordered = refundObservation([b, a], "GBP", 100);
  assert.equal(first.sourceFingerprint, reordered.sourceFingerprint);
  assert.equal(first.totalMinor, 1500);
  assert.notEqual(refundObservation([a, a], "GBP", 100).sourceFingerprint, refundObservation([a], "GBP", 100).sourceFingerprint);
  assert.equal(refundObservation([a, a], "GBP", 100).totalMinor, 2000);
  assert.ok(!JSON.stringify(first).includes("refundId"));
});

test("unattributed external and uncertain outcomes hold money; only explicit overlap avoids double-counting", () => {
  const unknown = refundBalance({ paidMinor: 4000, currency: "GBP", divisor: 100, confirmed: [1000], reservations: [500], observedMinor: 1000, matchedMinor: 0 });
  assert.equal(unknown.externalUnmatchedMinor, 1000);
  assert.equal(unknown.availableMinor, 1500);
  assert.equal(unknown.blockers.length, 1);
  const matched = refundBalance({ paidMinor: 4000, currency: "GBP", divisor: 100, confirmed: [1000], reservations: [500], observedMinor: 1000, matchedMinor: 1000 });
  assert.equal(matched.availableMinor, 2500);
  assert.deepEqual(matched.blockers, []);
  assert.equal(refundBalance({ paidMinor: 4000, currency: "GBP", divisor: 100, confirmed: [1000], reservations: [3500], observedMinor: 0, matchedMinor: 0 }).blockers.length, 1);
});
