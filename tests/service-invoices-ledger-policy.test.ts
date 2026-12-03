import assert from "node:assert/strict";
import test from "node:test";
import { parseTransactionFilters, transactionCategory } from "../lib/transactions/policy";
import { calculateTransactionReportTotals, reportCsv, transactionReportRange, type TransactionReportRow } from "../lib/transactions/report-policy";
import { invoiceDate, invoiceReference } from "../lib/service-invoices/policy";

function row(category: string, signedAmountMinor: number, group: TransactionReportRow["group"]): TransactionReportRow {
  return { id: category, entryId: category, shopId: "", shopName: "Workspace service invoice", transactionDate: "2026-12-03T00:00:00Z", reportDate: "2026-12-03", group, category, status: "confirmed", signedAmountMinor, currency: "GBP", divisor: 100, source: "peppypress_service_invoice", reference: "PP-75-FIXTURE", orderId: null, orderReference: null, lineId: null, sku: null, exceptionReference: null, exclusionReason: null, includedInConfirmedTotal: true, entryHref: "/work/service-invoices/engagement/invoice", orderHref: null, description: "Fixture invoice source." };
}

test("PP040 invoice credits and settlements retain distinct totals without a second expense or merchant-trading effect", () => {
  const rows = [row("service_invoice_charge", -7500, "service_charges"), row("service_invoice_credit", 1000, "service_charges"), row("service_invoice_payment", -4000, "service_payments")];
  const totals = calculateTransactionReportTotals(rows);
  assert.equal(totals.find((item) => item.group === "service_charges")!.confirmedMinor, -6500);
  assert.equal(totals.find((item) => item.group === "service_payments")!.confirmedMinor, -4000);
  assert.ok(!totals.some((item) => item.group === "merchant_trading" || item.group === "payout_movements"));
  const csv = reportCsv({ rows, range: transactionReportRange("2026-12-01", "2026-12-31") });
  assert.match(csv, /"service_invoice_charge","-75\.00"/u);
  assert.match(csv, /"service_invoice_credit","10\.00"/u);
  assert.match(csv, /"service_invoice_payment","-40\.00"/u);
  assert.match(csv, /Service invoice payments \(settlement\)/u);
});

test("PP040 invoice source categories can be filtered but cannot be forged through generic transaction writes", () => {
  for (const category of ["service_invoice_charge", "service_invoice_credit", "service_invoice_payment"]) {
    assert.equal(parseTransactionFilters({ category }).category, category);
    assert.throws(() => transactionCategory(category));
  }
  assert.throws(() => parseTransactionFilters({ category: "unrecognised_invoice_category" }));
});

test("PP040 references remain bounded after Unicode normalisation and invalid calendar years fail as field errors", () => {
  assert.equal(invoiceReference("  inv-040  "), "INV-040");
  assert.equal(invoiceReference("\uFF29\uFF2E\uFF36-040"), "INV-040");
  assert.throws(() => invoiceReference("\uFB03".repeat(100)), (error: unknown) => error instanceof Error && "field" in error && error.field === "reference");
  for (const date of ["0000-01-01", "2026-02-30"]) assert.throws(() => invoiceDate(date, "issueDate"));
});
