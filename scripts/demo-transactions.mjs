import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Every provider, mail and storage response is a disposable local fixture.
 * Recording financial evidence neither moves money nor creates supplier work. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:transactions -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database; const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live provider calls are disabled in the transactions fixture."); };
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, { readyTransactionSources }, { createTransactionService }] = await Promise.all([import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"), import("../tests/helpers/transaction-fixtures.ts"), import("../lib/transactions/service.ts")]);
    console.log("Preparing a disposable CosyHousePrints receipt and its original approved cost estimate. All amounts below are illustrative GBP fixture evidence; no live order, charge or refund is created.");
    database = await createTestDatabase(); const { owner, workspace, shopB } = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(48).toString("hex")), fixture = await readyTransactionSources({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage() }, shopB.id), transactions = createTransactionService({ database: database.prisma, now: fixture.now }), orderId = fixture.order.order.id;
    const gbp = (view) => { const group = view.contribution.currencies.find((row) => row.currency === "GBP"); assert.ok(group); return group; };
    async function synchronize() { await transactions.synchronize(owner, workspace.id, { shopId: shopB.id, requestKey: randomUUID() }); return transactions.order(owner, workspace.id, orderId); }
    function actual(reference, category, amountMinor, extra = {}) { return { shopId: shopB.id, source: category === "marketplace_fee" ? "marketplace_statement" : "supplier_statement", reference, category, status: "confirmed", amountMinor, currency: "GBP", occurredAt: fixture.dates.charges, orderId, description: "Illustrative confirmed local statement amount for the original Kingfisher receipt.", evidence: "The fixture merchant checked this exact external reference and amount; DoodleFleet moved no money.", confirmed: true, requestKey: randomUUID(), ...extra }; }
    let view = await synchronize(); assert.equal(gbp(view).confirmedMinor, 3900); assert.equal(gbp(view).complete, false); assert.equal(view.entries.filter((row) => row.category === "supplier_production" && row.status === "estimate").reduce((sum, row) => sum + row.amountMinor, 0), 1100);
    console.log("1. The real receipt retains GBP40 gross item sales, GBP4 discount and GBP3 buyer-paid postage (GBP39 paid). Its GBP11 PP023 production estimate is visible, and missing actual costs keep confirmed contribution incomplete.");

    const production = actual("FIXTURE-SUPPLIER-PRODUCTION-12", "supplier_production", 1200, { lineId: fixture.line.id }), imports = await Promise.all([transactions.record(owner, workspace.id, production), transactions.record(owner, workspace.id, { ...production, requestKey: randomUUID() })]); assert.equal(imports[0].entry.id, imports[1].entry.id);
    await transactions.record(owner, workspace.id, actual("FIXTURE-ETSY-FEE-2", "marketplace_fee", 200)); await transactions.record(owner, workspace.id, actual("FIXTURE-SUPPLIER-POSTAGE-4", "supplier_postage", 400));
    view = await synchronize(); assert.equal(gbp(view).confirmedMinor, 2100); assert.equal(gbp(view).complete, true); const comparison = gbp(view).comparisons.find((row) => row.category === "supplier_production"); assert.equal(comparison.estimateMinor, 1100); assert.equal(comparison.actualMinor, 1200); assert.equal(comparison.differenceMinor, 100);
    console.log("2. The GBP12 production charge was imported concurrently twice but counted once. With GBP2 marketplace fee and GBP4 supplier postage, confirmed contribution is GBP21. The original GBP11 estimate and GBP1 difference remain visible.");

    fixture.setTime(fixture.dates.refund); const refund = await fixture.proposeRefund(500); assert.equal(gbp(await synchronize()).confirmedMinor, 2100); await fixture.approveRefund(refund.revision.id); assert.equal(gbp(await synchronize()).confirmedMinor, 2100); await fixture.confirmRefund(refund.revision.id, "FIXTURE-ETSY-LATER-REFUND-5"); view = await synchronize(); assert.equal(gbp(view).confirmedMinor, 1600); assert.equal(new Date(view.entries.find((row) => row.category === "refund" && row.status === "confirmed").occurredAt).toISOString(), fixture.dates.refund);
    console.log("3. Proposed and approved refund records have no confirmed financial effect. The separately evidenced GBP5 external refund on 4 December reduces contribution to GBP16 and retains its own completion date.");

    fixture.setTime(fixture.dates.reprint); const replacement = await fixture.approvedReprint(600); view = await synchronize(); assert.equal(gbp(view).confirmedMinor, 1600); assert.equal(gbp(view).complete, false);
    await transactions.record(owner, workspace.id, actual("FIXTURE-SUPPLIER-LATER-REPRINT-6", "reprint", 600, { lineId: fixture.line.id, replacementRevisionId: replacement.review.revisionId, occurredAt: fixture.dates.reprint })); view = await synchronize(); assert.equal(gbp(view).confirmedMinor, 1000); assert.equal(gbp(view).complete, true); const days = new Set(view.entries.filter((row) => row.status === "confirmed").map((row) => new Date(row.occurredAt).toISOString().slice(0, 10))); assert.ok(days.has("2026-12-03") && days.has("2026-12-04") && days.has("2026-12-05"));
    console.log("4. Reprint consent remains an estimate until a separate actual GBP6 charge is recorded on 5 December. Final confirmed contribution is GBP10. Sale/charges, refund and reprint retain all three dates; no replacement order was placed.");
    assert.equal(fixture.connection.calls.filter((call) => call.method === "POST" && !call.path.endsWith("/oauth/token")).length, 0); assert.equal(await database.prisma.supplierSubmissionIntent.count({ where: { workspaceId: workspace.id } }), 0);
  } catch {
    console.error("The disposable transactions fixture failed. Run focused transaction tests for diagnostics; private financial evidence and credentials are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable transaction data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Transaction fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
