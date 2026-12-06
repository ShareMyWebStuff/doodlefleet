import assert from "node:assert/strict";
import test from "node:test";
import { calculateTransactionContribution, TransactionCalculationError } from "../lib/transactions/calculations";
import type { FinancialContributionPart, TransactionCategory } from "../lib/transactions/source-policy";

function part(category: TransactionCategory, amountMinor: number | null, overrides: Partial<FinancialContributionPart> = {}): FinancialContributionPart {
  return { entryId: category, category, amountMinor, status: amountMinor === null ? "estimate" : "confirmed", currency: "GBP", divisor: 100, occurredAt: "2026-12-03T12:00:00Z", orderId: "order-a", lineId: null, source: "fixture", reference: category, description: category, componentKey: category + ":order", ...overrides };
}
const actualSale = () => [part("gross", 4000), part("discount", 400), part("buyer_postage", 300), part("marketplace_fee", 200), part("supplier_production", 1200), part("supplier_postage", 400)];

test("PP038 confirmed contribution is GBP21, then later refund and reprint leave GBP10 without rewriting their dates", () => {
  const rows = [...actualSale(), part("supplier_production", 1100, { entryId: "estimate", status: "estimate", reference: "PP023-11", lineId: "line-a", componentKey: "supplier_production:line-a" })], initial = calculateTransactionContribution(rows).currencies[0];
  assert.equal(initial.confirmedMinor, 2100); assert.equal(initial.provisionalMinor, 2100); assert.equal(initial.complete, true);
  assert.equal(initial.categories.find((row) => row.category === "supplier_production")!.differenceMinor, 100);
  assert.equal(initial.comparisons.find((row) => row.category === "supplier_production")!.differenceMinor, 100);
  const later = [...rows, part("refund", 500, { occurredAt: "2026-12-04T10:00:00Z", reference: "ETSY-REFUND-1" }), part("reprint", 600, { occurredAt: "2026-12-05T11:00:00Z", reference: "SUPPLIER-REPRINT-1", componentKey: "reprint:case-a" })], before = JSON.stringify(later), result = calculateTransactionContribution(later);
  assert.equal(result.currencies[0].confirmedMinor, 1000); assert.equal(result.currencies[0].provisionalMinor, 1000); assert.equal(JSON.stringify(later), before);
  assert.deepEqual([...new Set(later.map((row) => String(row.occurredAt).slice(0, 10)))], ["2026-12-03", "2026-12-04", "2026-12-05"]);
});

test("missing expected supplier cost is incomplete; a confirmed known zero resolves it", () => {
  const rows = actualSale().filter((row) => row.category !== "supplier_postage"), unknown = part("supplier_postage", null, { source: "expectation", reference: "postage-not-supplied" });
  const missing = calculateTransactionContribution([...rows, unknown]).currencies[0];
  assert.equal(missing.complete, false); assert.equal(missing.provisionalMinor, null); assert.equal(missing.missing[0].category, "supplier_postage");
  const resolved = calculateTransactionContribution([...rows, unknown, part("supplier_postage", 0, { entryId: "explicit-zero", reference: "NO-SUPPLIER-POSTAGE-CHARGE" })]).currencies[0];
  assert.equal(resolved.complete, true); assert.equal(resolved.confirmedMinor, 2500); assert.equal(resolved.provisionalMinor, 2500);
});

test("known forecasts replace only their own missing placeholder, while actuals replace estimates rather than adding to them", () => {
  const missing = part("supplier_production", null, { source: "expectation", lineId: "line-a", componentKey: "supplier_production:line-a" }), estimate = part("supplier_production", 1100, { entryId: "known-forecast", status: "estimate", lineId: "line-a", componentKey: "supplier_production:line-a" });
  const forecast = calculateTransactionContribution([part("gross", 4000), missing, estimate]).currencies[0];
  assert.equal(forecast.provisionalMinor, 2900); assert.equal(forecast.complete, false); assert.equal(forecast.categories.find((row) => row.category === "supplier_production")!.estimateMinor, 1100);
  const incurred = calculateTransactionContribution([part("gross", 4000), missing, estimate, part("supplier_production", 1200)]).currencies[0];
  assert.equal(incurred.confirmedMinor, 2800); assert.equal(incurred.provisionalMinor, 2800); assert.equal(incurred.complete, true);
});

test("one line's cost cannot clear another line or order; an explicit whole-order charge covers that order's line forecasts", () => {
  const estimates = ["a", "b"].map((line) => part("supplier_production", 550, { entryId: `estimate-${line}`, status: "estimate", lineId: line, componentKey: `supplier_production:${line}` }));
  const partial = calculateTransactionContribution([...estimates, part("supplier_production", 600, { lineId: "a" })]).currencies[0];
  assert.equal(partial.missing.length, 1); assert.equal(partial.missing[0].lineId, "b"); assert.equal(partial.provisionalMinor, -1150);
  const otherOrder = calculateTransactionContribution([...estimates, part("supplier_production", 1100, { orderId: "different-order" })]).currencies[0]; assert.equal(otherOrder.complete, false);
  const whole = calculateTransactionContribution([...estimates, part("supplier_production", 1200)]).currencies[0];
  assert.equal(whole.complete, true); assert.equal(whole.confirmedMinor, -1200); assert.equal(whole.provisionalMinor, -1200); assert.equal(whole.comparisons.length, 1); assert.equal(whole.comparisons[0].differenceMinor, 100);
});

test("a reconciled supplier parent is attributed once by its parts; sending both parent and breakdown to arithmetic is rejected", () => {
  const parts = [part("supplier_production", 1200, { entryId: "one-invoice" }), part("supplier_postage", 400, { entryId: "one-invoice" })], result = calculateTransactionContribution(parts).currencies[0];
  assert.equal(result.confirmedMinor, -1600); assert.equal(result.entryCount, 1);
  assert.throws(() => calculateTransactionContribution([...parts, part("supplier_charge", 1600, { entryId: "one-invoice" })]), TransactionCalculationError);
});

test("currency totals remain separate and sales tax is visible without being counted as earnings", () => {
  const result = calculateTransactionContribution([...actualSale(), part("tax", 780), part("marketplace_fee", 250, { currency: "USD", reference: "USD-ONLY-FEE" })]);
  assert.equal(result.currencies.find((row) => row.currency === "GBP")!.confirmedMinor, 2100); assert.equal(result.currencies.find((row) => row.currency === "GBP")!.taxMinor, 780); assert.equal(result.currencies.find((row) => row.currency === "USD")!.confirmedMinor, -250);
  const conflictingDivisor = calculateTransactionContribution([part("gross", 1000), part("marketplace_fee", 100, { divisor: 1000 })]);
  assert.equal(conflictingDivisor.currencies.length, 2); assert.equal(conflictingDivisor.complete, false);
});

test("replacement history keeps earlier forecasts inactive and an unrelated replacement charge cannot clear the current obligation", () => {
  const rows = [part("reprint", 600, { entryId: "old-approval", status: "estimate", active: false, componentKey: "reprint:case-a" }), part("reprint", 900, { entryId: "new-approval", status: "estimate", componentKey: "reprint:case-a" }), part("reprint", 700, { componentKey: "reprint:case-a" })], result = calculateTransactionContribution(rows).currencies[0];
  assert.equal(result.complete, true); assert.equal(result.confirmedMinor, -700); assert.equal(result.provisionalMinor, -700); assert.equal(result.categories[0].estimateMinor, 900); assert.equal(result.comparisons[0].differenceMinor, -200);
  const separate = calculateTransactionContribution([...rows.filter((row) => row.status === "estimate"), part("reprint", 700, { componentKey: "reprint:case-b" })]).currencies[0];
  assert.equal(separate.complete, false); assert.equal(separate.missing[0].componentKey, "reprint:case-a");
});

test("a proposed refund notice has no financial effect, while an unknown external outcome keeps reconciliation incomplete", () => {
  const rows = actualSale(), proposal = { code: "refund_proposal", message: "Proposed only", reference: "proposal-1", blocking: false }, actual = calculateTransactionContribution(rows, [proposal]);
  assert.equal(actual.complete, true); assert.equal(actual.currencies[0].confirmedMinor, 2100);
  const unknown = calculateTransactionContribution(rows, [{ ...proposal, code: "refund_uncertain", blocking: true }]);
  assert.equal(unknown.complete, false); assert.equal(unknown.currencies[0].confirmedMinor, 2100);
});

test("alternative estimates for one component select a single dated forecast rather than adding quotation history", () => {
  const rows = [part("supplier_production", 1100, { entryId: "forecast-a", reference: "quote-a", status: "estimate", occurredAt: "2026-12-01T10:00:00Z" }), part("supplier_production", 1000, { entryId: "forecast-b", reference: "quote-b", status: "estimate", occurredAt: "2026-12-02T10:00:00Z" }), part("supplier_production", 1200, { occurredAt: "2026-12-03T10:00:00Z" })];
  const result = calculateTransactionContribution(rows).currencies[0];
  assert.equal(result.confirmedMinor, -1200); assert.equal(result.provisionalMinor, -1200); assert.equal(result.categories[0].estimateMinor, 1000); assert.equal(result.comparisons[0].differenceMinor, 200); assert.equal(rows.filter((row) => row.status === "estimate").length, 2);
  assert.deepEqual(calculateTransactionContribution([...rows].reverse()), calculateTransactionContribution(rows));
});

test("a quote issued after a charge cannot rewrite that charge's earlier estimate comparison", () => {
  const result = calculateTransactionContribution([part("supplier_production", 1100, { entryId: "original", status: "estimate", occurredAt: "2026-12-01T10:00:00Z" }), part("supplier_production", 1200, { occurredAt: "2026-12-03T10:00:00Z" }), part("supplier_production", 1000, { entryId: "later-quote", status: "estimate", occurredAt: "2026-12-04T10:00:00Z" })]).currencies[0];
  assert.equal(result.categories[0].estimateMinor, 1100); assert.equal(result.categories[0].differenceMinor, 100); assert.equal(result.comparisons[0].differenceMinor, 100); assert.equal(result.provisionalMinor, -1200);
});

test("an explicit aggregate quote replaces per-line forecasts, while distinct fee components remain additive", () => {
  const lines = ["a", "b"].map((id) => part("supplier_production", 550, { entryId: `line-${id}`, status: "estimate", lineId: id, componentKey: `supplier_production:${id}` })), aggregate = part("supplier_production", 1100, { entryId: "aggregate", status: "estimate" });
  const result = calculateTransactionContribution([...lines, aggregate, part("supplier_production", 1200)]).currencies[0];
  assert.equal(result.categories[0].estimateMinor, 1100); assert.equal(result.comparisons[0].differenceMinor, 100); assert.equal(result.provisionalMinor, -1200);
  const fees = calculateTransactionContribution([part("marketplace_fee", 100, { status: "estimate", entryId: "listing", lineId: "a", componentKey: "marketplace_fee:listing" }), part("marketplace_fee", 50, { status: "estimate", entryId: "fixed", componentKey: "marketplace_fee:fixed_order" }), part("marketplace_fee", 150)]).currencies[0];
  assert.equal(fees.categories[0].estimateMinor, 150); assert.equal(fees.provisionalMinor, -150); assert.equal(fees.comparisons[0].differenceMinor, 0);
});

test("a partial line charge is not added to a whole-order forecast as though the forecast were an additional expense", () => {
  const result = calculateTransactionContribution([part("supplier_production", 1100, { status: "estimate", entryId: "whole-order-quote" }), part("supplier_production", 600, { lineId: "a" })]).currencies[0];
  assert.equal(result.confirmedMinor, -600); assert.equal(result.complete, false); assert.equal(result.provisionalMinor, null); assert.equal(result.comparisons[0].differenceMinor, null);
});


test("PP039 payouts and DoodleFleet service charges never change merchant order contribution", () => {
  const merchant = calculateTransactionContribution(actualSale());
  const separate = [part("payout_in", 2100), part("payout_out", 500), part("peppypress_service_charge", 900)];
  assert.deepEqual(calculateTransactionContribution([...actualSale(), ...separate]), merchant);
  assert.deepEqual(calculateTransactionContribution(separate), { currencies: [], complete: false });
});
