import assert from "node:assert/strict";
import test from "node:test";
import { invoiceAmount, invoiceCurrency, invoiceDate, invoiceDecimalMinor, invoiceFields, invoiceQuantity, invoiceReference, ServiceInvoiceError } from "../lib/service-invoices/policy";

test("PP040 uses exact agreement currency minor units and distinguishes missing costs from an agreed zero", () => {
  assert.equal(invoiceDecimalMinor("60.00", "GBP"), 6000);
  assert.equal(invoiceDecimalMinor("0.00", "GBP"), 0);
  assert.equal(invoiceDecimalMinor("60.00", "JPY"), 60);
  assert.equal(invoiceDecimalMinor("15.01", "KWD"), 15010);
  for (const value of [null, "60.001", "1e2", "-15.00", "20000000.01"]) assert.throws(() => invoiceDecimalMinor(value, "GBP"), ServiceInvoiceError);
  assert.throws(() => invoiceDecimalMinor("1.01", "JPY"), ServiceInvoiceError);
  for (const value of [null, undefined, "0", -1, 1.5, Number.NaN]) assert.throws(() => invoiceAmount(value, "rate"), ServiceInvoiceError);
  assert.equal(invoiceAmount(0, "rate"), 0);
  assert.equal(invoiceCurrency("GBP"), "GBP");
  assert.throws(() => invoiceCurrency("ZZZ"), ServiceInvoiceError);
});

test("PP040 normalises stable merchant references, validates dates and refuses forged decisions", () => {
  assert.equal(invoiceReference("  ext-December-001  "), "EXT-DECEMBER-001");
  assert.equal(invoiceReference("ＥＸＴ-001"), "EXT-001");
  assert.equal(invoiceDate("2026-12-03", "issueDate").toISOString(), "2026-12-03T00:00:00.000Z");
  for (const value of ["2026-02-30", "2026-13-01", "03/12/2026", "2026-12-03T00:00:00Z"]) assert.throws(() => invoiceDate(value, "date"), ServiceInvoiceError);
  for (const quantity of [0, -1, 0.5, "1", 1_000_001]) assert.throws(() => invoiceQuantity(quantity), ServiceInvoiceError);
  for (const field of ["approved", "allowanceUsed", "issuedTotal", "merchantId", "paid"]) assert.throws(() => invoiceFields({ requestKey: "fixture", [field]: true }, ["requestKey"]), ServiceInvoiceError);
});
