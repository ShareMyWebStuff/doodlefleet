import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createTransactionService } from "../lib/transactions/service";
import type { TransactionDetail, TransactionGrants, TransactionList, TransactionOrder } from "../lib/transactions/policy";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { readyTransactionSources } from "./helpers/transaction-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";
import { receiptPrivateSentinels } from "./helpers/etsy-receipt-fixtures";
import { setFixtureTransactions } from "./helpers/transactions-runtime";

register(new URL("./helpers/transactions-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
const gbp = (view: TransactionOrder) => { const result = view.contribution.currencies.find((row) => row.currency === "GBP"); assert.ok(result); return result; };

test("PP038 reconciles genuine order income, actual charges and later remedies without duplicated financial effects", { timeout: 240_000 }, async (t) => {
  const database = await createTestDatabase(), keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], previous = Object.fromEntries(keys.map((key) => [key, process.env[key]])), secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const actors = await listingEditorActors(database, baseURL, secret), { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shopB, shopA, foreignShop } = actors;
  const live: string[] = []; globalThis.fetch = async (input) => { live.push(input instanceof Request ? input.url : String(input)); throw new Error("Reconciliation fixtures cannot contact live providers or move money."); };
  const fixture = await readyTransactionSources({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage() }, shopB.id), service = createTransactionService({ database: database.prisma, now: fixture.now }); setFixtureTransactions(service);
  const listRoute = await import("../app/api/workspaces/[workspaceId]/transactions/route"), entryRoute = await import("../app/api/workspaces/[workspaceId]/transactions/[entryId]/route"), allocateRoute = await import("../app/api/workspaces/[workspaceId]/transactions/[entryId]/allocate/route"), syncRoute = await import("../app/api/workspaces/[workspaceId]/transactions/synchronize/route"), orderRoute = await import("../app/api/workspaces/[workspaceId]/orders/[orderId]/transactions/route"), grantsRoute = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/finance-access/route"), grantRoute = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/finance-access/grants/route"), revokeRoute = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/finance-access/grants/[grantId]/revoke/route");
  const context = (extra: Record<string, string> = {}, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, orderId: fixture.order.order.id, entryId: "", shopId: shopB.id, grantId: "", ...extra }) });
  function request(person: ListingEditorIdentity | null, path = "transactions", input?: unknown, wid = workspace.id, origin = baseURL) { return new Request(`${baseURL}/api/workspaces/${wid}/${path}`, { method: input === undefined ? "GET" : "POST", headers: { ...(person ? { cookie: person.cookie } : {}), ...(input === undefined ? {} : { origin, "content-type": "application/json" }) }, ...(input === undefined ? {} : { body: JSON.stringify(input) }) }); }
  async function ok(response: Response) { assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); assert.match(response.headers.get("cache-control") ?? "", /private|no-store/u); return response.json(); }
  async function order(orderId = fixture.order.order.id, person = owner) { return ok(await orderRoute.GET(request(person, `orders/${orderId}/transactions`), context({ orderId }))) as Promise<TransactionOrder>; }
  async function list(person = owner, query = "") { return ok(await listRoute.GET(request(person, "transactions" + query), context())) as Promise<TransactionList>; }
  async function synchronize() { return ok(await syncRoute.POST(request(owner, "transactions/synchronize", { shopId: shopB.id, requestKey: randomUUID() }), context())) as Promise<TransactionList>; }
  const recordInput = (reference: string, category: string, amountMinor: number | null, extra: Record<string, unknown> = {}) => ({ shopId: shopB.id, source: category === "marketplace_fee" ? "marketplace_statement" : "supplier_statement", reference, category, status: "confirmed", amountMinor, currency: "GBP", occurredAt: fixture.dates.charges, description: "Illustrative actual financial evidence for the local Kingfisher order.", evidence: "Merchant inspected this exact local statement reference and amount. No provider write or money movement occurred.", confirmed: true, requestKey: randomUUID(), ...extra });
  async function record(reference: string, category: string, amountMinor: number | null, extra: Record<string, unknown> = {}, person = owner) { return ok(await listRoute.POST(request(person, "transactions", recordInput(reference, category, amountMinor, extra)), context())) as Promise<TransactionDetail>; }
  async function allocate(entryId: string, parts: { orderId: string; lineId?: string; category: string; amountMinor: number }[], expectedRevision = 0, extra: Record<string, unknown> = {}, person = owner) { return ok(await allocateRoute.POST(request(person, `transactions/${entryId}/allocate`, { expectedRevision, parts, reason: "Merchant checked the exact original statement and scoped order identifiers before allocating this charge once.", confirmed: true, requestKey: randomUUID(), ...extra }), context({ entryId }))) as Promise<TransactionDetail>; }
  let serial = 0;
  async function anotherOrder() { const raw = structuredClone(fixture.raw); raw.receipt_id = 38139000 + ++serial; for (const line of raw.transactions) { line.receipt_id = raw.receipt_id; line.transaction_id = 48139000 + serial; } return fixture.ingest(raw); }
  let productionId = "", approvedReplacementId = "", refundExecutionCount = 0, financeGrantId = "";

  await t.test("real receipt income is preserved, production estimate stays separate and missing actual costs remain incomplete", async () => {
    await synchronize(); const view = await order(), value = gbp(view);
    assert.equal(value.complete, false); assert.equal(value.confirmedMinor, 3900); assert.ok(value.missing.some((item) => item.category === "supplier_production")); assert.ok(value.missing.some((item) => item.category === "supplier_postage")); assert.ok(value.missing.some((item) => item.category === "marketplace_fee"));
    assert.equal(view.entries.filter((entry) => entry.category === "gross" && entry.status === "confirmed").reduce((sum, entry) => sum + entry.amountMinor!, 0), 4000);
    assert.equal(view.entries.find((entry) => entry.category === "discount" && entry.status === "confirmed")!.amountMinor, 400);
    assert.equal(view.entries.find((entry) => entry.category === "buyer_postage" && entry.status === "confirmed")!.amountMinor, 300);
    assert.equal(view.entries.filter((entry) => entry.category === "supplier_production" && entry.status === "estimate").reduce((sum, entry) => sum + entry.amountMinor!, 0), 1100);
    assert.ok(view.entries.filter((entry) => entry.sourceBound).every((entry) => entry.occurredAt)); assert.equal(view.sourceIssues.length, 0);
  });
  await t.test("concurrent actual import counts the stable production charge once and preserves its GBP1 difference from the estimate", async () => {
    const input = recordInput("PRINTSHRIMP-FIXTURE-PRODUCTION-12", "supplier_production", 1200, { orderId: fixture.order.order.id, lineId: fixture.line.id });
    const results = await Promise.all([listRoute.POST(request(owner, "transactions", input), context()), listRoute.POST(request(owner, "transactions", { ...input, requestKey: randomUUID() }), context())]);
    const imported = await Promise.all(results.map(ok)) as TransactionDetail[]; assert.equal(imported[0].entry.id, imported[1].entry.id); productionId = imported[0].entry.id;
    await record("ETSY-FIXTURE-FEE-2", "marketplace_fee", 200, { orderId: fixture.order.order.id }); await record("PRINTSHRIMP-FIXTURE-POSTAGE-4", "supplier_postage", 400, { orderId: fixture.order.order.id });
    const view = await order(), value = gbp(view); assert.equal(value.complete, true); assert.equal(value.confirmedMinor, 2100);
    const comparison = value.comparisons.find((item) => item.category === "supplier_production"); assert.ok(comparison); assert.equal(comparison.estimateMinor, 1100); assert.equal(comparison.actualMinor, 1200); assert.equal(comparison.differenceMinor, 100);
    assert.equal(view.entries.filter((entry) => entry.id === productionId).length, 1); assert.ok(view.entries.some((entry) => entry.category === "supplier_production" && entry.status === "estimate"));
    const changed = await listRoute.POST(request(owner, "transactions", { ...input, amountMinor: 1300, requestKey: randomUUID() }), context()); assert.equal(changed.status, 409); assert.equal(gbp(await order()).confirmedMinor, 2100);
  });
  await t.test("a proposed or approved refund has no confirmed financial effect; a later real PP037 completion reduces contribution on its own date", async () => {
    fixture.setTime(fixture.dates.refund); const pending = await fixture.proposeRefund(500); await synchronize(); assert.equal(gbp(await order()).confirmedMinor, 2100);
    await fixture.approveRefund(pending.revision.id); await synchronize(); assert.equal(gbp(await order()).confirmedMinor, 2100);
    const completed = await fixture.confirmRefund(pending.revision.id, "ETSY-FIXTURE-REFUND-5"); refundExecutionCount = completed.refunds.flatMap((row) => row.revisions).filter((row) => row.execution?.status === "confirmed").length;
    await synchronize(); let view = await order(); assert.equal(gbp(view).confirmedMinor, 1600); const refund = view.entries.find((entry) => entry.category === "refund" && entry.status === "confirmed"); assert.ok(refund); assert.equal(new Date(refund.occurredAt).toISOString(), fixture.dates.refund); assert.ok(refund.reference.includes("ETSY-FIXTURE-REFUND-5"));
    await fixture.confirmRefund(pending.revision.id, "ETSY-FIXTURE-REFUND-5"); await Promise.all([synchronize(), synchronize()]); view = await order(); assert.equal(gbp(view).confirmedMinor, 1600); assert.equal(view.entries.filter((entry) => entry.category === "refund" && entry.status === "confirmed").length, 1);
  });
  await t.test("replacement approval remains an estimate; its separately recorded actual GBP6 cost produces GBP10 on the third date", async () => {
    fixture.setTime(fixture.dates.reprint); const replacement = await fixture.approvedReprint(600); approvedReplacementId = replacement.review.revisionId; await synchronize();
    let view = await order(); assert.equal(gbp(view).confirmedMinor, 1600); assert.equal(gbp(view).complete, false); assert.ok(view.entries.some((entry) => entry.category === "reprint" && entry.status === "estimate" && entry.amountMinor === 600));
    await record("PRINTSHRIMP-FIXTURE-REPRINT-6", "reprint", 600, { orderId: fixture.order.order.id, lineId: fixture.line.id, replacementRevisionId: approvedReplacementId, occurredAt: fixture.dates.reprint });
    view = await order(); assert.equal(gbp(view).confirmedMinor, 1000); assert.equal(gbp(view).complete, true);
    const dates = new Set(view.entries.filter((entry) => entry.status === "confirmed").map((entry) => new Date(entry.occurredAt).toISOString().slice(0, 10))); for (const day of ["2026-12-03", "2026-12-04", "2026-12-05"]) assert.ok(dates.has(day));
  });
  await t.test("two genuine partial refunds against one receipt remain distinct while a replay contributes nothing", async () => {
    const pending = await fixture.proposeRefund(200, "A separate legitimate GBP2 fixture adjustment, not a replay of the GBP5 refund."); await fixture.approveRefund(pending.revision.id); await fixture.confirmRefund(pending.revision.id, "ETSY-FIXTURE-REFUND-2", fixture.dates.reprint);
    await synchronize(); await fixture.confirmRefund(pending.revision.id, "ETSY-FIXTURE-REFUND-2", fixture.dates.reprint); await synchronize(); const view = await order(), refunds = view.entries.filter((entry) => entry.category === "refund" && entry.status === "confirmed"); assert.equal(refunds.length, 2); assert.equal(refunds.reduce((sum, row) => sum + row.amountMinor!, 0), 700); assert.equal(gbp(view).confirmedMinor, 800);
    assert.equal(await database.prisma.orderRefundExecution.count({ where: { orderId: fixture.order.order.id, status: "confirmed" } }), refundExecutionCount + 1);
  });
  await t.test("one combined supplier charge is reconciled to exact components; its parent and breakdown never inflate the cost", async () => {
    const target = await anotherOrder(), line = target.lines[0]; await synchronize(); const parent = await record("PRINTSHRIMP-COMBINED-16", "supplier_charge", 1600);
    assert.equal(parent.entry.unallocated, true); assert.equal(parent.entry.parts.length, 0);
    const invalid = await allocateRoute.POST(request(owner, `transactions/${parent.entry.id}/allocate`, { expectedRevision: 0, parts: [{ orderId: target.order.id, lineId: line.id, category: "supplier_production", amountMinor: 1200 }, { orderId: target.order.id, category: "supplier_postage", amountMinor: 300 }], reason: "A GBP15 breakdown cannot settle a GBP16 statement charge.", confirmed: true, requestKey: randomUUID() }), context({ entryId: parent.entry.id })); assert.equal(invalid.status, 400);
    const input = { requestKey: randomUUID() }, parts = [{ orderId: target.order.id, lineId: line.id, category: "supplier_production", amountMinor: 1200 }, { orderId: target.order.id, category: "supplier_postage", amountMinor: 400 }];
    const allocated = await allocate(parent.entry.id, parts, 0, input); assert.equal(allocated.entry.unallocated, false); assert.equal(allocated.entry.parts.length, 2); assert.equal(allocated.entry.parts.reduce((sum, part) => sum + part.amountMinor, 0), 1600);
    await allocate(parent.entry.id, parts, 0, input); await record("ETSY-COMBINED-ORDER-FEE-2", "marketplace_fee", 200, { orderId: target.order.id }); const view = await order(target.order.id); assert.equal(gbp(view).complete, true); assert.equal(gbp(view).confirmedMinor, 2100); assert.equal(view.entries.filter((entry) => entry.id === parent.entry.id).length, 1);
  });
  await t.test("a named finance Operator may resolve an unmatched source reference once; ordinary grants and ambiguous matches grant no financial authority", async () => {
    for (const person of [operator, reviewer, admin, stranger]) assert.equal((await listRoute.GET(request(person), context())).status, 403);
    const granted = await ok(await grantRoute.POST(request(owner, `shops/${shopB.id}/finance-access/grants`, { userId: operator.id, expiresAt: "2026-12-10T12:00:00Z", reason: "Owner authorises this named Operator only for this shop's financial evidence and reconciliation; no refund approval, buyer data or supplier submission.", confirmed: true, requestKey: randomUUID() }), context())) as TransactionGrants; financeGrantId = granted.grants.find((row) => row.userId === operator.id && row.active)!.id;
    for (const person of [owner, operator]) assert.equal((await listRoute.POST(request(person, "transactions", recordInput("CANNOT-INVENT-CANONICAL-REFUND", "refund", 500, { source: "pp037_refund", orderId: fixture.order.order.id })), context())).status, 400);
    assert.equal((await listRoute.GET(request(operator, `transactions?shopId=${shopA.id}`), context())).status, 403);
    const target = await anotherOrder(), unmatched = await record("PRINTSHRIMP-UNMATCHED-7", "supplier_production", 700, { externalOrderReference: "UNRESOLVED-SUPPLIER-REFERENCE" }); assert.equal(unmatched.entry.unallocated, true); assert.equal(unmatched.entry.parts.length, 0);
    const grantedView = await list(operator, "?view=unallocated"); assert.ok(grantedView.entries.some((entry) => entry.id === unmatched.entry.id)); assert.ok(grantedView.shops.every((shop) => shop.id === shopB.id));
    const before = gbp(await order(target.order.id)).confirmedMinor, allocation = [{ orderId: target.order.id, lineId: target.lines[0].id, category: "supplier_production", amountMinor: 700 }], key = { requestKey: randomUUID() };
    await Promise.all([allocate(unmatched.entry.id, allocation, 0, key, operator), allocate(unmatched.entry.id, allocation, 0, key, operator)]);
    const after = await order(target.order.id, operator); assert.equal(gbp(after).confirmedMinor, before - 700); assert.equal(after.entries.filter((entry) => entry.id === unmatched.entry.id).length, 1);
    await assert.rejects(fixture.receipts.get(operator, workspace.id, target.order.id)); assert.equal((await grantsRoute.GET(request(operator, `shops/${shopB.id}/finance-access`), context())).status, 403);
    assert.equal((await orderRoute.GET(request(operator, `orders/${fixture.order.order.id}/transactions`), context({ shopId: shopA.id, orderId: fixture.order.order.id }))).status, 200, "Route shop context cannot change the order's authoritative shop.");
  });
  await t.test("separate currencies and explicit zero costs do not become a guessed converted total or a missing input", async () => {
    await record("SUPPLIER-USD-FEE-1", "marketplace_fee", 100, { orderId: fixture.order.order.id, currency: "USD" }); const mixed = await order(); assert.equal(mixed.contribution.currencies.length, 2); assert.equal(gbp(mixed).confirmedMinor, 800); assert.equal(mixed.contribution.currencies.find((row) => row.currency === "USD")!.confirmedMinor, -100);
    const target = await anotherOrder(); await synchronize(); await record("ZERO-ORDER-PRODUCTION-12", "supplier_production", 1200, { orderId: target.order.id, lineId: target.lines[0].id }); await record("ZERO-ORDER-POSTAGE-4", "supplier_postage", 400, { orderId: target.order.id }); assert.equal(gbp(await order(target.order.id)).complete, false);
    await record("KNOWN-ZERO-MARKETPLACE-FEE", "marketplace_fee", 0, { orderId: target.order.id }); const zero = await order(target.order.id); assert.equal(gbp(zero).complete, true); assert.equal(gbp(zero).confirmedMinor, 2300); assert.ok(zero.entries.some((entry) => entry.reference === "KNOWN-ZERO-MARKETPLACE-FEE" && entry.amountMinor === 0));
  });
  await t.test("direct reads, financial allocation, revoked forms and all source evidence remain within current shop/workspace authority", async () => {
    const view = await list(); assert.ok(!JSON.stringify(view).includes("fixture-receipt-access")); for (const sentinel of receiptPrivateSentinels) assert.ok(!JSON.stringify(view).includes(sentinel));
    for (const person of [null, stranger, admin]) { assert.equal((await entryRoute.GET(request(person, `transactions/${productionId}`), context({ entryId: productionId }))).status, person ? 403 : 401); assert.equal((await orderRoute.GET(request(person, `orders/${fixture.order.order.id}/transactions`), context())).status, person ? 403 : 401); }
    assert.equal((await entryRoute.GET(request(stranger, `transactions/${productionId}`, undefined, foreignWorkspace.id), context({ entryId: productionId }, foreignWorkspace.id))).status, 404);
    const cross = await listRoute.POST(request(owner, "transactions", recordInput("FOREIGN-ORDER-CHARGE", "supplier_postage", 100, { shopId: foreignShop.id, orderId: fixture.order.order.id })), context()); assert.ok([403, 404].includes(cross.status));
    assert.equal((await listRoute.POST(request(owner, "transactions", recordInput("FORGED-ORIGIN", "marketplace_fee", 1), workspace.id, "https://foreign.example.test"), context())).status, 403);
    const original = await ok(await entryRoute.GET(request(operator, `transactions/${productionId}`), context({ entryId: productionId }))) as TransactionDetail;
    await ok(await revokeRoute.POST(request(owner, `shops/${shopB.id}/finance-access/grants/${financeGrantId}/revoke`, { reason: "Owner revoked reconciliation while the Operator's entry form was open.", requestKey: randomUUID() }), context({ grantId: financeGrantId })));
    const denied = await allocateRoute.POST(request(operator, `transactions/${productionId}/allocate`, { expectedRevision: original.entry.currentAllocation, parts: [{ orderId: fixture.order.order.id, lineId: fixture.line.id, category: "supplier_production", amountMinor: 1200 }], reason: "An already-open form cannot save after revocation.", confirmed: true, requestKey: randomUUID() }), context({ entryId: productionId })); assert.equal(denied.status, 403); assert.equal((await listRoute.GET(request(operator), context())).status, 403);
    assert.equal((await service.list(operator, personalWorkspace.id)).access.role, "owner"); assert.equal(live.length, 0); assert.equal(fixture.connection.calls.filter((call) => call.method === "POST" && !call.path.endsWith("/oauth/token")).length, 0); assert.ok(approvedReplacementId); assert.equal(await database.prisma.customerReplacement.count({ where: { workspaceId: workspace.id } }), 1);
  });
});
