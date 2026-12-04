import assert from "node:assert/strict";
import test from "node:test";
import type { PricingInputs } from "../lib/pricing/calculations";
import type { PricingSnapshot } from "../lib/pricing/policy";
import type { FinancialContributionPart, TransactionCategory } from "../lib/transactions/source-policy";
import { calculatePerformanceCurrencies, calculatePerformanceOrder, performanceSourceIssuesAtCutoff } from "../lib/performance-reviews/calculations";
import { performanceMarginBps, performanceMonthRange } from "../lib/performance-reviews/policy";
import { buildTransactionReportRows, parseTransactionReportDates, transactionReportCutoff } from "../lib/transactions/report-policy";
import type { TransactionEntryRecord } from "../lib/transactions/policy";
import { transactionEntryAsOf } from "../lib/transactions/report-service";
import type { TransactionEntryRow } from "../lib/transactions/data";

const inputs: PricingInputs = { currency: "GBP", itemPriceMinor: 4000, discountMinor: 0, buyerDeliveryMinor: 0, productionCostMinor: 1200, shippingCostMinor: 0, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 400, otherCostMinor: 0, minNetItemPriceMinor: 0, maxDiscountBps: 10_000, targetContributionMinor: 0, feeBasis: "net_item" };
const approved = (id = "line-a", input = inputs) => ({ line: { id, sku: "KINGFISHER-A3", quantity: 1, pricingVersionId: "price-v1", pricingVersion: 1, pricingHref: "/pricing/v1", estimateIssue: null }, snapshot: { inputs: input, variant: { sku: "KINGFISHER-A3", type: "physical" } } as PricingSnapshot });
const part = (category: TransactionCategory, amountMinor: number | null, extra: Partial<FinancialContributionPart> = {}): FinancialContributionPart => ({ entryId: category + ":" + String(amountMinor), category, amountMinor, status: amountMinor === null ? "estimate" : "confirmed", currency: "GBP", divisor: 100, occurredAt: "2026-11-03T12:00:00.000Z", orderId: "order-a", lineId: null, source: "fixture", reference: category, description: "Safe amount fixture", componentKey: category + ":order", ...extra });
const parts = () => [part("gross", 4000), part("discount", 0), part("buyer_postage", 0), part("supplier_production", 1200, { status: "estimate", lineId: "line-a" }), part("supplier_postage", 0, { status: "estimate", lineId: "line-a" }), part("marketplace_fee", 400, { status: "estimate", lineId: "line-a" }), part("marketplace_fee", 0, { status: "estimate", componentKey: "marketplace_fee:fixed_order" }), part("supplier_production", 1400), part("supplier_postage", 0), part("marketplace_fee", 400)];
function order(value: Partial<Parameters<typeof calculatePerformanceOrder>[0]> = {}) { return calculatePerformanceOrder({ id: "order-a", reference: "ETSY-A", purchaseAt: "2026-11-03T12:00:00.000Z", href: "/workspaces/w/orders/order-a", entriesHref: "/workspaces/w/orders/order-a/transactions", currency: "GBP", divisor: 100, approved: [approved()], parts: parts(), periodContributionMinor: 2200, expectedLineCount: 1, ...value }); }

test("PP056 approved purchase estimate £24/60% compares to actual £22/55% with a £2 supplier-charge explanation", () => {
  const result = order();
  assert.equal(result.complete, true); assert.equal(result.estimatedContributionMinor, 2400); assert.equal(result.estimatedMarginBps, 6000);
  assert.equal(result.actualContributionMinor, 2200); assert.equal(result.actualMarginBps, 5500); assert.equal(result.varianceMinor, -200);
  assert.deepEqual(result.explanations.map((row) => [row.category, row.estimatedMinor, row.actualMinor, row.contributionDifferenceMinor]), [["supplier_production", 1200, 1400, -200]]);
  assert.equal(result.unexplainedVarianceMinor, 0); assert.equal(result.includedInMargin, true);
});

test("PP056 a missing actual supplier cost stays uncosted while known postings still reconcile and never yield a margin", () => {
  const costed = order(), uncosted = order({ id: "order-b", parts: parts().filter((row) => !(row.category === "supplier_production" && row.status === "confirmed")), periodContributionMinor: 3600 });
  assert.equal(uncosted.complete, false); assert.equal(uncosted.actualMarginBps, null); assert.equal(uncosted.varianceMinor, null); assert.equal(uncosted.includedInMargin, false);
  assert.ok(uncosted.missing.some((row) => row.category === "supplier_production"));
  const result = calculatePerformanceCurrencies([costed, uncosted], [{ currency: "GBP", divisor: 100, confirmedMinor: 5800 }])[0];
  assert.equal(result.orderCount, 2); assert.equal(result.uncostedOrderCount, 1); assert.equal(result.costedOrderCount, 1);
  assert.equal(result.confirmedContributionMinor, 5800); assert.equal(result.marginContributionMinor, 2200); assert.equal(result.actualMarginBps, 5500); assert.equal(result.complete, false);
});

test("PP056 known zero charges count as zero, while confirmed refunds/reprints explain the contribution change and tax stays pass-through", () => {
  const result = order({ parts: [...parts(), part("refund", 500), part("reprint", 600), part("tax", 300)] });
  assert.equal(result.complete, true); assert.equal(result.actualContributionMinor, 1100); assert.equal(result.actualMarginBps, 2750);
  assert.equal(result.varianceMinor, -1300); assert.equal(result.unexplainedVarianceMinor, 0);
  assert.deepEqual(result.explanations.map((row) => [row.category, row.contributionDifferenceMinor]), [["supplier_production", -200], ["refund", -500], ["reprint", -600]]);
});

test("PP056 shared fixed fees and buyer delivery assumptions are counted once across approved line estimates", () => {
  const fixed = { ...inputs, paymentFixedMinor: 100 }, result = order({ approved: [approved("line-a", fixed), approved("line-b", fixed)], expectedLineCount: 2, parts: [part("gross", 8000), part("supplier_production", 2400), part("supplier_postage", 0), part("marketplace_fee", 900)] });
  assert.equal(result.complete, true); assert.equal(result.estimatedRevenueMinor, 8000); assert.equal(result.estimatedContributionMinor, 4700); assert.equal(result.actualContributionMinor, 4700);
  assert.equal(result.varianceMinor, 0); assert.equal(result.unexplainedVarianceMinor, 0);
});

test("PP056 period adjustments and currencies remain separate from purchase-cohort comparisons", () => {
  const result = calculatePerformanceCurrencies([order()], [{ currency: "GBP", divisor: 100, confirmedMinor: 1700 }, { currency: "USD", divisor: 100, confirmedMinor: -900 }]);
  assert.equal(result[0].periodAdjustmentsMinor, -500); assert.equal(result[0].marginContributionMinor, 2200);
  assert.equal(result[1].currency, "USD"); assert.equal(result[1].confirmedContributionMinor, -900); assert.equal(result[1].costedOrderCount, 0); assert.equal(result[1].actualMarginBps, null);
  const mixed = order({ parts: [...parts(), part("supplier_postage", 500, { currency: "USD" })] }); assert.equal(mixed.includedInMargin, false); assert.ok(mixed.missing.some((row) => row.category === "currency"));
});

test("PP056 a past cut-off cannot silently clear an uncertain refund or unknown refund-tax allocation", () => {
  const observedAt = "2026-12-12T12:00:00.000Z", cutoff = "2026-12-10T12:00:00.000Z";
  for (const code of ["refund_uncertain", "refund_tax_allocation"]) {
    const issue = { code, orderId: "order-a", reference: "refund/source-a", message: "Reconcile the exact refund outcome and tax allocation.", href: "/workspaces/w/orders/order-a/transactions" };
    const historical = performanceSourceIssuesAtCutoff([issue], "order-a", cutoff, observedAt), result = order({ issues: historical });
    assert.equal(historical[0].code, `historical_${code}`); assert.match(historical[0].message, /status at the requested historical cut-off cannot be established/u);
    assert.equal(result.includedInMargin, false); assert.equal(result.actualMarginBps, null); assert.equal(result.varianceMinor, null);
    assert.match(result.missing[0].reason, /historical margin remains incomplete/u);
    assert.equal(performanceSourceIssuesAtCutoff([issue], "order-a", observedAt, observedAt)[0], issue);
  }
  const advisory = { code: "refund_proposal", orderId: "order-a", reference: "proposal/a", message: "An unexecuted proposal has no financial effect.", blocking: false };
  assert.equal(order({ issues: performanceSourceIssuesAtCutoff([advisory], "order-a", cutoff, observedAt) }).complete, true);
  assert.equal(order({ issues: performanceSourceIssuesAtCutoff([], "order-a", cutoff, observedAt) }).complete, true);
});

test("PP056 reporting months, integer margins and source cut-offs reject unsupported or future values", () => {
  assert.equal(performanceMonthRange("2026-03").endAtExclusive, "2026-03-31T23:00:00.000Z");
  assert.equal(performanceMarginBps(-100, 4000), -250); assert.equal(performanceMarginBps(100, 0), null);
  assert.throws(() => performanceMonthRange("2026-13")); assert.throws(() => performanceMarginBps(Number.MAX_SAFE_INTEGER, 1));
  const now = new Date("2026-12-10T12:00:00.000Z");
  assert.equal(transactionReportCutoff("2026-12-09T12:00:00Z", now), "2026-12-09T12:00:00.000Z");
  for (const value of ["2026-02-30T00:00:00Z", "2026-12-11T12:00:00Z", "2026-12-09", ["2026-12-09T12:00:00Z"]]) assert.throws(() => transactionReportCutoff(value, now));
  assert.equal(parseTransactionReportDates({ cutoff: "2026-12-09T12:00:00Z" }, now).cutoff, "2026-12-09T12:00:00.000Z");
});

test("PP056 PP039 projections exclude late-known entries and retain the allocation version known at the cut-off", () => {
  const cutoff = "2026-12-10T12:00:00.000Z", createdAt = new Date("2026-12-03T12:00:00.000Z"), lateAt = new Date("2026-12-12T12:00:00.000Z");
  const filters = { shopId: "shop-a", currency: "GBP", orderId: "", category: "", view: "all" as const, page: 1, group: "merchant_trading" as const, startDate: "2026-12-01", endDate: "2026-12-31", cutoff };
  const entry = { id: "entry-a", shopId: "shop-a", shopName: "CosyHousePrints", source: "fixture", reference: "supplier/a", category: "supplier_production", status: "confirmed", amountMinor: 1400, currency: "GBP", divisor: 100, occurredAt: createdAt, createdAt, description: "Supplier charge", evidence: "Non-sensitive reference", componentKey: "supplier_production:order", sourceBound: false, boundOrderId: "order-a", boundLineId: null, replacementRevisionId: null, currentAllocation: 0, unallocated: false, matchingIssue: null, sourceIdentifiers: {}, parts: [], recordedByName: "Operator", href: "/workspaces/w/transactions/entry-a" } satisfies TransactionEntryRecord;
  const rows = buildTransactionReportRows([entry, { ...entry, id: "late", createdAt: lateAt }], [], filters); assert.equal(rows.length, 1); assert.equal(rows[0].entryId, "entry-a");
  const source = { allocations: [{ number: 2, createdAt: lateAt }, { number: 1, createdAt }], currentAllocation: 2 } as unknown as TransactionEntryRow;
  const known = transactionEntryAsOf(source, cutoff); assert.equal(known.currentAllocation, 1); assert.equal(known.allocations.length, 1); assert.equal(source.currentAllocation, 2);
});
