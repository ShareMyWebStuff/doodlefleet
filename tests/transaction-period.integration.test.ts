import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createTransactionService } from "../lib/transactions/service";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";
import { readyTransactionPeriodSources, transactionCsvRows, transactionPeriodActual } from "./helpers/transaction-period-fixtures";
import { setFixtureTransactions } from "./helpers/transactions-runtime";

register(new URL("./helpers/transactions-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
const december = { startDate: "2026-12-01", endDate: "2026-12-31", currency: "GBP" };
function csvTotal(rows: Record<string, string>[], category: string, currency = "GBP") {
  return Number(rows.filter((row) => row.category === category && row.currency === currency && row.included_in_confirmed_total === "yes").reduce((sum, row) => {
    assert.match(row.signed_amount, /^-?\d+\.\d{2}$/u);
    return sum + BigInt(row.signed_amount.replace(".", ""));
  }, 0n));
}

test("PP039 period reconciliation and full CSV retain transaction dates, categories and shop authority", { timeout: 240_000 }, async (t) => {
  const database = await createTestDatabase(), keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], previous = Object.fromEntries(keys.map((key) => [key, process.env[key]])), secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const actors = await listingEditorActors(database, baseURL, secret), { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shopA, shopB, foreignShop } = actors;
  let liveCalls = 0; globalThis.fetch = async () => { liveCalls++; throw new Error("Period reconciliation fixtures cannot call live providers."); };
  const fixture = await readyTransactionPeriodSources({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage() }, shopB.id), service = createTransactionService({ database: database.prisma, now: fixture.now });
  setFixtureTransactions(service);
  const exportRoute = await import("../app/api/workspaces/[workspaceId]/transactions/export/route"), reportRoute = await import("../app/api/workspaces/[workspaceId]/transactions/report/route");
  const orderId = fixture.order.order.id, context = (wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid }) });
  function request(person: ListingEditorIdentity | null, query: Record<string, string> = {}, wid = workspace.id, endpoint = "export") { return new Request(`${baseURL}/api/workspaces/${wid}/transactions/${endpoint}?${new URLSearchParams(query)}`, { headers: person ? { cookie: person.cookie } : {} }); }
  async function record(reference: string, category: string, amountMinor: number, extra: Record<string, unknown> = {}, targetOrder: string | null = orderId) { return service.record(owner, workspace.id, transactionPeriodActual(shopB.id, targetOrder, reference, category, amountMinor, extra)); }
  async function report(query: Record<string, unknown> = {}) { return service.report(owner, workspace.id, { ...december, shopId: shopB.id, orderId, ...query }, { allRows: true }); }
  function total(view: Awaited<ReturnType<typeof report>>, group = "merchant_trading", currency = "GBP") { const value = view.totals.find((row) => row.group === group && row.currency === currency); assert.ok(value); return value; }
  async function csv(query: Record<string, string> = {}, person = owner, wid = workspace.id) { const response = await exportRoute.GET(request(person, { ...december, shopId: shopB.id, orderId, ...query }, wid), context(wid)); assert.equal(response.status, 200); assert.match(response.headers.get("content-type") ?? "", /text\/csv/iu); assert.match(response.headers.get("cache-control") ?? "", /private|no-store/iu); assert.match(response.headers.get("content-disposition") ?? "", /attachment/iu); return transactionCsvRows(await response.text()); }

  await t.test("four nonzero merchant-trading entries reconcile GBP21 on the screen and in CSV; payouts and service fees stay separate", async () => {
    await record("PP039-FEE-2", "marketplace_fee", 200); await record("PP039-PRODUCTION-12", "supplier_production", 1200);
    fixture.setTime(fixture.dates.refund); const refund = await fixture.proposeRefund(500, "Exact period fixture GBP5 partial refund."); await fixture.approveRefund(refund.revision.id); await fixture.confirmRefund(refund.revision.id, "PP039-REFUND-5");
    let view = await report(); assert.equal(total(view).confirmedMinor, 2100); assert.equal(view.range.timeZone, "Europe/London"); assert.equal(view.range.startAt, "2026-12-01T00:00:00.000Z"); assert.equal(view.range.endAtExclusive, "2027-01-01T00:00:00.000Z");
    const trading = view.rows.filter((row) => row.includedInConfirmedTotal && row.group === "merchant_trading" && row.signedAmountMinor !== 0); assert.equal(trading.length, 4); assert.deepEqual(trading.map((row) => row.signedAmountMinor).sort((a, b) => a! - b!), [-1200, -500, -200, 4000]); assert.ok(trading.every((row) => row.orderId === orderId && row.orderReference));
    await record("PP039-PAYOUT-15", "payout_out", 1500, {}, null); await record("PP039-SERVICE-3", "peppypress_service_charge", 300, {}, null);
    view = await report({ orderId: "" }); assert.equal(total(view).confirmedMinor, 2100); assert.equal(total(view, "payout_movements").confirmedMinor, -1500); assert.equal(total(view, "service_charges").confirmedMinor, -300);
    const rows = await csv({ orderId: "" }); assert.equal(rows.length, view.rows.length); assert.equal(csvTotal(rows, "Merchant trading"), 2100); assert.equal(csvTotal(rows, "Payout movements"), -1500); assert.equal(csvTotal(rows, "DoodleFleet service charges"), -300);
    assert.equal(new Set(rows.map((row) => row.row_id)).size, rows.length); assert.ok(rows.every((row) => row.reporting_time_zone === "Europe/London" && row.period_start === december.startDate && row.period_end === december.endDate));
    assert.ok(rows.some((row) => Object.values(row).includes("PP039-REFUND-5") || Object.values(row).some((value) => value.includes("PP039-REFUND-5"))));
  });

  await t.test("a refund on the next month's first day leaves GBP26 in December and minus GBP5 in January, retaining the original order", async () => {
    const raw = structuredClone(fixture.raw); raw.receipt_id = 38139039; raw.transactions[0].receipt_id = raw.receipt_id; raw.transactions[0].transaction_id = 48139039; const later = await fixture.ingest(raw), secondId = later.order.id;
    await record("PP039-SECOND-FEE-2", "marketplace_fee", 200, {}, secondId); await record("PP039-SECOND-PRODUCTION-12", "supplier_production", 1200, {}, secondId);
    fixture.setTime("2027-01-02T10:00:00Z");
    await fixture.refunds.recordExternalFact(owner, workspace.id, secondId, { amountMinor: 500, currency: "GBP", lines: [{ lineId: later.lines[0].id, quantity: 1 }], reason: "Merchant retained a genuine fixture refund made in the following period.", channel: "etsy_manual", externalReference: "PP039-JANUARY-REFUND-5", outcome: "confirmed", completedAt: "2027-01-01T00:00:00Z", evidence: "Local fixture reference from the merchant's channel statement; no real refund.", confirmed: true, requestKey: randomUUID() });
    const before = await report({ orderId: secondId }), after = await report({ orderId: secondId, startDate: "2027-01-01", endDate: "2027-01-31" });
    assert.equal(total(before).confirmedMinor, 2600); assert.equal(total(after).confirmedMinor, -500); assert.equal(after.rows.length, 1); assert.equal(after.rows[0].reportDate, "2027-01-01"); assert.equal(after.rows[0].orderId, secondId); assert.equal(after.rows[0].orderReference, raw.receipt_id.toString());
    const exported = await csv({ orderId: secondId, startDate: "2027-01-01", endDate: "2027-01-31" }); assert.equal(exported.length, 1); assert.equal(csvTotal(exported, "Merchant trading"), -500); assert.equal(exported[0].order_id, secondId); assert.ok(Object.values(exported[0]).some((value) => value.includes("PP039-JANUARY-REFUND-5")));
  });

  await t.test("estimates and unmatched actual charges remain explicit and excluded; currencies never mix", async () => {
    const unmatched = await record("PP039-UNMATCHED", "supplier_postage", 700, { externalOrderReference: "NO-SUCH-ORDER" }, null);
    await record("PP039-USD-FEE", "marketplace_fee", 250, { currency: "USD" });
    const filtered = await report(); assert.equal(total(filtered).confirmedMinor, 2100); assert.ok(filtered.rows.some((row) => row.status === "estimate" && !row.includedInConfirmedTotal)); assert.ok(filtered.rows.every((row) => row.currency === "GBP"));
    const all = await report({ currency: "", orderId: "" }), exception = all.rows.find((row) => row.entryId === unmatched.entry.id); assert.ok(exception); assert.equal(exception.includedInConfirmedTotal, false); assert.equal(exception.signedAmountMinor, -700); assert.ok(exception.exceptionReference); assert.ok(exception.exclusionReason); assert.equal(total(all).confirmedMinor, 4700); assert.equal(total(all, "merchant_trading", "USD").confirmedMinor, -250);
    const rows = await csv({ orderId: "", currency: "" }); assert.ok(rows.some((row) => row.status === "estimate" && row.included_in_confirmed_total === "no")); assert.ok(rows.some((row) => row.stable_reference === "PP039-UNMATCHED" && row.exception_reference && row.exception_or_exclusion_reason && row.included_in_confirmed_total === "no")); assert.equal(csvTotal(rows, "Merchant trading"), 4700); assert.equal(csvTotal(rows, "Merchant trading", "USD"), -250);
  });

  await t.test("the export spans all pages exactly once and safely escapes user-supplied spreadsheet formulas", async () => {
    for (let index = 0; index < 105; index++) await record(`PP039-PAGE-${String(index).padStart(3, "0")}`, "other_cost", 1, {}, null);
    await record("=SUM(1,2)", "other_cost", 1, { description: "+A malicious-looking, quoted \"source\"\nremains literal text." }, null);
    const query = { ...december, shopId: shopB.id, currency: "GBP", view: "unallocated" }, first = await service.report(owner, workspace.id, query), second = await service.report(owner, workspace.id, { ...query, page: 2 }), full = await service.report(owner, workspace.id, query, { allRows: true });
    assert.equal(first.rows.length, 100); assert.ok(second.rows.length > 0); assert.equal(new Set([...first.rows, ...second.rows].map((row) => row.id)).size, full.rows.length); assert.equal(full.totalRows, full.rows.length);
    const rows = await csv({ orderId: "", view: "unallocated", page: "2" }); assert.equal(rows.length, full.rows.length); assert.equal(new Set(rows.map((row) => row.row_id)).size, rows.length); assert.deepEqual(new Set(rows.map((row) => row.row_id)), new Set(full.rows.map((row) => row.id))); assert.equal(rows.filter((row) => Object.values(row).some((value) => value.startsWith("PP039-PAGE-"))).length, 105); assert.ok(rows.some((row) => Object.values(row).includes("'=SUM(1,2)"))); assert.ok(!rows.some((row) => Object.values(row).includes("=SUM(1,2)")));
    assert.ok(rows.some((row) => Object.values(row).includes("'+A malicious-looking, quoted \"source\"\nremains literal text.")));
  });

  await t.test("current shop grants protect both report and direct CSV requests, including a revoked signed-in operator", async () => {
    for (const person of [operator, reviewer, admin, stranger]) assert.equal((await exportRoute.GET(request(person, { ...december, shopId: shopB.id }), context())).status, 403);
    assert.equal((await exportRoute.GET(request(null, december), context())).status, 401);
    assert.ok([403, 404].includes((await exportRoute.GET(request(owner, { ...december, shopId: foreignShop.id }), context())).status));
    assert.ok([403, 404].includes((await exportRoute.GET(request(owner, december, foreignWorkspace.id), context(foreignWorkspace.id))).status));
    const granted = await service.grant(owner, workspace.id, shopB.id, { userId: operator.id, expiresAt: "2027-01-03T10:00:00Z", reason: "Named shop-only period reconciliation grant.", confirmed: true, requestKey: randomUUID() }), grant = granted.grants.find((row) => row.userId === operator.id && row.active); assert.ok(grant);
    assert.equal((await exportRoute.GET(request(operator, { ...december, shopId: shopB.id }), context())).status, 200); assert.equal((await exportRoute.GET(request(operator, { ...december, shopId: shopA.id }), context())).status, 403);
    const response = await reportRoute.GET(request(operator, { ...december, shopId: shopB.id }, workspace.id, "report"), context()); assert.equal(response.status, 200); const view = await response.json(); assert.equal(view.shops.length, 1); assert.equal(view.shops[0].id, shopB.id);
    await service.revoke(owner, workspace.id, shopB.id, { grantId: grant.id, reason: "Bookkeeping engagement ended.", requestKey: randomUUID() });
    assert.equal((await exportRoute.GET(request(operator, { ...december, shopId: shopB.id }), context())).status, 403); assert.equal((await reportRoute.GET(request(operator, december, workspace.id, "report"), context())).status, 403); assert.equal((await service.report(operator, personalWorkspace.id, december)).access.role, "owner"); assert.equal(liveCalls, 0);
  });
});
