import assert from "node:assert/strict";
import test from "node:test";
import type { TransactionEntryRecord } from "../lib/transactions/policy";
import { buildTransactionReportRows, calculateTransactionReportTotals, formatSignedAmount, parseTransactionReportDates, reportCsv, transactionReportRange, TransactionReportError, type TransactionReportFilters } from "../lib/transactions/report-policy";
import { transactionSourceLabel } from "../lib/transactions/source-policy";

const filters: TransactionReportFilters = { startDate: "2026-06-01", endDate: "2026-06-30", group: "", shopId: "", orderId: "", currency: "", category: "", view: "all", page: 1 };
function entry(category: string, amountMinor: number | null, extra: Partial<TransactionEntryRecord> = {}): TransactionEntryRecord {
  return { id: category, shopId: "shop-a", shopName: "CosyHousePrints", source: "fixture", reference: `REF-${category}`, category, status: amountMinor === null ? "estimate" : "confirmed", amountMinor, currency: "GBP", divisor: 100, occurredAt: new Date("2026-06-12T10:00:00Z"), createdAt: new Date("2026-07-20T10:00:00Z"), description: category, evidence: "Retained fixture evidence.", componentKey: `${category}:order`, sourceBound: true, boundOrderId: "order-a", boundLineId: null, replacementRevisionId: null, currentAllocation: 0, unallocated: false, matchingIssue: null, sourceIdentifiers: {}, parts: [], recordedByName: "Merchant", href: `/workspaces/workspace-a/transactions/${category}`, ...extra };
}
const orders = [{ id: "order-a", reference: "ORDER-A", receiptId: "ETSY-RECEIPT-A", lines: [{ id: "line-a", sku: "KINGFISHER-A3" }] }, { id: "order-b", reference: "ORDER-B", receiptId: "ETSY-RECEIPT-B", lines: [] }];

test("legacy service identifiers display and export as DoodleFleet while retaining their financial category", () => {
  const rows = buildTransactionReportRows([entry("peppypress_service_charge", 900, { id: "legacy-service-fee", reference: "FEE-001", source: "peppypress_service_invoice", boundOrderId: null, description: "Recorded service fee" })], orders, filters);
  assert.equal(rows[0].category, "peppypress_service_charge");
  assert.equal(rows[0].source, "peppypress_service_invoice");
  assert.equal(calculateTransactionReportTotals(rows)[0].confirmedMinor, -900);
  assert.equal(transactionSourceLabel(rows[0].source), "DoodleFleet service invoice");
  const csv = reportCsv({ rows, range: transactionReportRange(filters.startDate, filters.endDate) });
  assert.match(csv, /"doodlefleet_service_charge"/u);
  assert.match(csv, /"doodlefleet_service_invoice"/u);
  assert.doesNotMatch(csv, /peppypress/iu);
});

test("PP039 London calendar reporting covers complete 23-hour and 25-hour days", () => {
  assert.deepEqual(transactionReportRange("2026-03-29", "2026-03-29"), { startDate: "2026-03-29", endDate: "2026-03-29", timeZone: "Europe/London", startAt: "2026-03-29T00:00:00.000Z", endAtExclusive: "2026-03-29T23:00:00.000Z" });
  const autumn = transactionReportRange("2026-10-25", "2026-10-25"); assert.equal(autumn.startAt, "2026-10-24T23:00:00.000Z"); assert.equal(autumn.endAtExclusive, "2026-10-26T00:00:00.000Z");
  assert.deepEqual(parseTransactionReportDates({}, new Date("2026-06-30T23:30:00Z")), { startDate: "2026-07-01", endDate: "2026-07-31", group: "" });
  for (const input of [{ startDate: "2026-02-30", endDate: "2026-03-01" }, { startDate: "2026-03-02", endDate: "2026-03-01" }, { startDate: "2026-03-01" }, { group: "anything" }, { startDate: ["2026-03-01"], endDate: "2026-03-31" }]) assert.throws(() => parseTransactionReportDates(input), TransactionReportError);
});

test("PP039 four signed trading rows sum to 21 separately from payouts, service charges and currencies", () => {
  const rows = buildTransactionReportRows([entry("gross", 4000), entry("marketplace_fee", 200), entry("supplier_production", 1200), entry("refund", 500), entry("payout_in", 3000, { boundOrderId: null }), entry("payout_out", 100, { boundOrderId: null }), entry("peppypress_service_charge", 900, { boundOrderId: null }), entry("gross", 700, { id: "usd-sale", currency: "USD" })], orders, filters), totals = calculateTransactionReportTotals(rows);
  assert.equal(rows.filter((row) => row.group === "merchant_trading" && row.currency === "GBP").length, 4);
  assert.equal(totals.find((row) => row.group === "merchant_trading" && row.currency === "GBP")!.confirmedMinor, 2100);
  assert.equal(totals.find((row) => row.group === "payout_movements")!.confirmedMinor, 2900);
  assert.equal(totals.find((row) => row.group === "service_charges")!.confirmedMinor, -900);
  assert.equal(totals.find((row) => row.currency === "USD")!.confirmedMinor, 700);
  const gbp = buildTransactionReportRows([entry("gross", 4000), entry("gross", 700, { currency: "USD" })], orders, { ...filters, currency: "GBP" }); assert.equal(gbp.length, 1);
});

test("PP039 actual transaction date puts a refund in July while retaining the original order", () => {
  const data = [entry("gross", 4000), entry("marketplace_fee", 200), entry("supplier_production", 1200), entry("refund", 500, { occurredAt: new Date("2026-06-30T23:00:00Z") })];
  const june = buildTransactionReportRows(data, orders, filters), july = buildTransactionReportRows(data, orders, { ...filters, startDate: "2026-07-01", endDate: "2026-07-31" });
  assert.equal(calculateTransactionReportTotals(june)[0].confirmedMinor, 2600); assert.equal(calculateTransactionReportTotals(july)[0].confirmedMinor, -500); assert.equal(july[0].reportDate, "2026-07-01"); assert.equal(july[0].orderReference, "ETSY-RECEIPT-A"); assert.match(july[0].orderHref!, /orders\/order-a\/transactions$/u);
});

test("PP039 estimates, unmatched actuals and pass-through tax remain visible without changing confirmed contribution", () => {
  const rows = buildTransactionReportRows([entry("gross", 4000), entry("supplier_production", 1100, { status: "estimate" }), entry("supplier_postage", null), entry("marketplace_fee", 200, { id: "unmatched", boundOrderId: null, unallocated: true, matchingIssue: "Supplier order reference not found." }), entry("tax", 500)], orders, filters), total = calculateTransactionReportTotals(rows)[0];
  assert.equal(total.confirmedMinor, 4000); assert.equal(total.estimateMinor, null); assert.equal(total.excludedActualMinor, -200); assert.equal(total.taxMinor, 500); assert.equal(total.exceptionCount, 2);
  const unmatched = rows.find((row) => row.entryId === "unmatched")!; assert.equal(unmatched.exceptionReference, "unmatched"); assert.equal(unmatched.signedAmountMinor, -200); assert.equal(unmatched.includedInConfirmedTotal, false); assert.match(unmatched.exclusionReason!, /not found/u);
  const csv = reportCsv({ rows, range: transactionReportRange(filters.startDate, filters.endDate) }); assert.match(csv, /"estimate","no"/u); assert.match(csv, /Supplier order reference not found/u);
});

test("PP039 a combined supplier charge counts only its current allocation parts and order filtering takes the selected share", () => {
  const combined = entry("supplier_charge", 1600, { currentAllocation: 2, parts: [{ id: "part-a", orderId: "order-a", lineId: "line-a", category: "supplier_production", componentKey: "a", amountMinor: 1200, receiptId: "ETSY-RECEIPT-A", sku: "KINGFISHER-A3" }, { id: "part-b", orderId: "order-b", lineId: null, category: "supplier_postage", componentKey: "b", amountMinor: 400, receiptId: "ETSY-RECEIPT-B", sku: null }] });
  const all = buildTransactionReportRows([combined], orders, filters); assert.equal(all.length, 2); assert.equal(calculateTransactionReportTotals(all)[0].confirmedMinor, -1600); assert.equal(new Set(all.map((row) => row.id)).size, 2);
  const selected = buildTransactionReportRows([combined], orders, { ...filters, orderId: "order-a" }); assert.equal(selected.length, 1); assert.equal(selected[0].signedAmountMinor, -1200); assert.equal(selected[0].sku, "KINGFISHER-A3");
  assert.equal(buildTransactionReportRows([combined], orders, { ...filters, category: "supplier_postage" })[0].signedAmountMinor, -400);
});

test("PP039 CSV quotes text, neutralises spreadsheet formulas, retains negative numeric values and exact currency decimals", () => {
  const rows = buildTransactionReportRows([entry("marketplace_fee", 200, { reference: "=HYPERLINK(\"bad\")", shopName: "@unsafe", description: "Line one,\nLine \"two\"" })], orders, filters), csv = reportCsv({ rows, range: transactionReportRange(filters.startDate, filters.endDate) });
  assert.ok(csv.startsWith("\uFEFF\"transaction_date\"")); assert.match(csv, /"-2\.00"/u); assert.match(csv, /"'@unsafe"/u); assert.match(csv, /"'=HYPERLINK\(""bad""\)"/u); assert.match(csv, /"Line one,\nLine ""two"""/u);
  assert.equal(formatSignedAmount(-1234, 1000), "-1.234"); assert.equal(formatSignedAmount(0, 100), "0.00"); assert.equal(formatSignedAmount(1234, 1), "1234"); assert.equal(formatSignedAmount(null, 100), "");
});
