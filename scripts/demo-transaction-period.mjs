import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Disposable fixture receipts, refund evidence and CSV; never live money. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:transaction-period -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database; const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live provider calls are disabled in the period reconciliation fixture."); };
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, { readyTransactionPeriodSources, transactionPeriodActual, transactionCsvRows }, { createTransactionService }, { reportCsv }] = await Promise.all([import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"), import("../tests/helpers/transaction-period-fixtures.ts"), import("../lib/transactions/service.ts"), import("../lib/transactions/report-policy.ts")]);
    console.log("Preparing disposable CosyHousePrints reporting evidence. No real orders, charges, refunds, emails or provider writes are created.");
    database = await createTestDatabase(); const { owner, workspace, shopB } = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(48).toString("hex")), fixture = await readyTransactionPeriodSources({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage() }, shopB.id), service = createTransactionService({ database: database.prisma, now: fixture.now }), orderId = fixture.order.order.id;
    const december = { startDate: "2026-12-01", endDate: "2026-12-31", shopId: shopB.id, currency: "GBP", orderId };
    async function record(reference, category, amountMinor, extra = {}, target = orderId) { return service.record(owner, workspace.id, transactionPeriodActual(shopB.id, target, reference, category, amountMinor, extra)); }
    async function report(query = {}) { return service.report(owner, workspace.id, { ...december, ...query }, { allRows: true }); }
    function total(view, group = "merchant_trading", currency = "GBP") { const value = view.totals.find((row) => row.group === group && row.currency === currency); assert.ok(value); return value.confirmedMinor; }
    function exportedTotal(rows, category, currency = "GBP") { return Number(rows.filter((row) => row.category === category && row.currency === currency && row.included_in_confirmed_total === "yes").reduce((sum, row) => sum + BigInt(row.signed_amount.replace(".", "")), 0n)); }

    await record("PERIOD-FIXTURE-FEE-2", "marketplace_fee", 200); await record("PERIOD-FIXTURE-PRODUCTION-12", "supplier_production", 1200);
    fixture.setTime(fixture.dates.refund); const refund = await fixture.proposeRefund(500, "Illustrative GBP5 period refund."); await fixture.approveRefund(refund.revision.id); await fixture.confirmRefund(refund.revision.id, "PERIOD-FIXTURE-REFUND-5");
    let view = await report(), exported = transactionCsvRows(reportCsv(view)); assert.equal(total(view), 2100); assert.equal(exportedTotal(exported, "Merchant trading"), 2100);
    console.log("1. December, Europe/London: GBP40 sale - GBP2 marketplace fee - GBP12 supplier charge - GBP5 confirmed refund = GBP21. The same four nonzero signed rows reconcile to GBP21 in the independently parsed CSV. Explicit zero receipt components remain traceable.");

    await record("PERIOD-FIXTURE-PAYOUT-15", "payout_out", 1500, {}, null); await record("PERIOD-FIXTURE-SERVICE-3", "peppypress_service_charge", 300, {}, null); view = await report({ orderId: "" }); exported = transactionCsvRows(reportCsv(view));
    assert.equal(total(view), 2100); assert.equal(total(view, "payout_movements"), -1500); assert.equal(total(view, "service_charges"), -300); assert.equal(exportedTotal(exported, "Merchant trading"), 2100);
    console.log("2. A GBP15 payout returned to the marketplace and GBP3 DoodleFleet charge appear in separate categories. Merchant trading remains GBP21; recording evidence does not initiate either payment.");

    const second = structuredClone(fixture.raw); second.receipt_id = 38139039; second.transactions[0].receipt_id = second.receipt_id; second.transactions[0].transaction_id = 48139039; const later = await fixture.ingest(second);
    await record("PERIOD-SECOND-FEE-2", "marketplace_fee", 200, {}, later.order.id); await record("PERIOD-SECOND-PRODUCTION-12", "supplier_production", 1200, {}, later.order.id); fixture.setTime("2027-01-02T10:00:00Z");
    await fixture.refunds.recordExternalFact(owner, workspace.id, later.order.id, { amountMinor: 500, currency: "GBP", lines: [{ lineId: later.lines[0].id, quantity: 1 }], reason: "Refund happened in January, irrespective of December's purchase.", channel: "etsy_manual", externalReference: "PERIOD-JANUARY-REFUND-5", outcome: "confirmed", completedAt: "2027-01-01T00:00:00Z", evidence: "This is an isolated fixture channel reference; no real buyer is refunded.", confirmed: true, requestKey: randomUUID() });
    const before = await report({ orderId: later.order.id }), after = await report({ orderId: later.order.id, startDate: "2027-01-01", endDate: "2027-01-31" }); assert.equal(total(before), 2600); assert.equal(total(after), -500); assert.equal(after.rows[0].orderId, later.order.id);
    console.log("3. A second GBP40 receipt with its refund dated 1 January reports GBP26 in December and -GBP5 in January. Both periods retain the original order reference.");

    await record("PERIOD-UNMATCHED-7", "supplier_postage", 700, { externalOrderReference: "UNMATCHED-FIXTURE-REFERENCE" }, null); await record("PERIOD-USD-FEE", "marketplace_fee", 250, { currency: "USD" });
    view = await report({ orderId: "", currency: "" }); assert.equal(total(view), 4700); assert.equal(total(view, "merchant_trading", "USD"), -250); assert.ok(view.rows.some((row) => row.status === "estimate" && !row.includedInConfirmedTotal)); assert.ok(view.rows.some((row) => row.reference === "PERIOD-UNMATCHED-7" && row.exceptionReference && !row.includedInConfirmedTotal));
    console.log("4. Original cost estimates and the unmatched GBP7 charge are labelled and excluded from confirmed trading. USD has its own subtotal; no conversion is invented.");

    for (let index = 0; index < 105; index++) await record(`PERIOD-PAGE-${String(index).padStart(3, "0")}`, "other_cost", 1, {}, null);
    const query = { ...december, orderId: "", view: "unallocated" }, page = await service.report(owner, workspace.id, query), all = await service.report(owner, workspace.id, query, { allRows: true }), rows = transactionCsvRows(reportCsv(all));
    assert.equal(page.rows.length, 100); assert.equal(rows.length, all.totalRows); assert.equal(new Set(rows.map((row) => row.row_id)).size, rows.length); assert.equal(rows.filter((row) => row.stable_reference.startsWith("PERIOD-PAGE-")).length, 105);
    console.log(`5. The screen page contains 100 rows. Full CSV contains all ${rows.length} matching exception rows, including 105 distinct additional references exactly once. Existing successful totals are unchanged by unmatched actuals.`);
    assert.equal(fixture.connection.calls.filter((call) => call.method === "POST" && !call.path.endsWith("/oauth/token")).length, 0); assert.equal(await database.prisma.supplierSubmissionIntent.count({ where: { workspaceId: workspace.id } }), 0);
  } catch {
    console.error("The disposable period fixture failed. Run focused transaction-period tests for diagnostics; credentials and private financial evidence are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable period reporting data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Period fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
