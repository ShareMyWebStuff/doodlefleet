import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { Prisma } from "../generated/prisma/client";
import { getDatabase } from "../lib/db";
import { createEtsyReceiptService } from "../lib/etsy-receipts/service";
import { createEtsyReceiptWorker } from "../lib/etsy-receipts/worker";
import type { EtsyOrderList, EtsyOrderDetail, EtsyReceiptJobDetail } from "../lib/etsy-receipts/policy";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { readyEtsyReceiptCatalogue, etsyReceiptConnectionFixture, etsyRawReceipt, etsyRawTransaction, receiptFixtureIds, receiptPrivateSentinels } from "./helpers/etsy-receipt-fixtures";
import { setFixtureEtsyReceiptService } from "./helpers/etsy-receipt-runtime";
import { renderFixtureStorage } from "./helpers/render-storage";

register(new URL("./helpers/etsy-receipt-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";

test("PP031 durable read-only receipt reconciliation preserves transaction identity, current payment state, safe checkpoints and order privacy", async (t) => {
  const database = await createTestDatabase(), keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], saved = Object.fromEntries(keys.map((key) => [key, process.env[key]])), originalFetch = globalThis.fetch, secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const actors = await listingEditorActors(database, baseURL, secret), { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, shopA, shopB } = actors;
  const outbound: string[] = []; globalThis.fetch = async (input) => { outbound.push(input instanceof Request ? input.url : String(input)); throw new Error("PP031 verification never calls live Etsy or a supplier."); };
  let clock = new Date("2026-12-03T09:00:00Z"); const now = () => clock, context = { database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage(), now }, retained = await readyEtsyReceiptCatalogue(context, shopA.id);
  await assert.rejects(retained.connection.connection.assertReceiptReadAllowed(owner, workspace.id, shopA.id), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403)); retained.connection.configuration.deployment.approvedScopes.push("transactions_r");
  await assert.rejects(retained.connection.connection.assertReceiptReadAllowed(owner, workspace.id, shopA.id), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409));
  const connection = await etsyReceiptConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, now }, retained.connection);
  const service = createEtsyReceiptService({ database: database.prisma, withSession: connection.withSession, checkConnection: (actor, wid, id) => connection.connection.assertReceiptReadAllowed(actor, wid, id), now, scheduleEnabled: false });
  const worker = () => createEtsyReceiptWorker({ database: database.prisma, withSession: connection.withSession, checkConnection: (actor, wid, id) => connection.connection.assertReceiptReadAllowed(actor, wid, id), now, pageSize: 2, retryDelayMs: 0, maxAttempts: 1, scheduleEnabled: false });
  setFixtureEtsyReceiptService(service);
  const listRoute = await import("../app/api/workspaces/[workspaceId]/orders/route"), detailRoute = await import("../app/api/workspaces/[workspaceId]/orders/[orderId]/route"), reconcileRoute = await import("../app/api/workspaces/[workspaceId]/orders/shops/[shopId]/reconcile/route"), jobRoute = await import("../app/api/workspaces/[workspaceId]/orders/jobs/[jobId]/route"), retryRoute = await import("../app/api/workspaces/[workspaceId]/orders/jobs/[jobId]/retry/route"), refreshRoute = await import("../app/api/workspaces/[workspaceId]/orders/[orderId]/refresh/route");
  const rootPath = (wid = workspace.id) => `/api/workspaces/${wid}/orders`, path = (suffix = "", wid = workspace.id) => rootPath(wid) + suffix;
  function request(person: ListingEditorIdentity | null, suffix = "", method = "GET", body?: unknown, wid = workspace.id, origin = baseURL) { return new Request(baseURL + path(suffix, wid), { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
  const rootContext = (wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid }) }), shopContext = (shopId = shopA.id, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, shopId }) }), orderContext = (orderId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, orderId }) }), jobContext = (jobId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, jobId }) });
  async function list() { const response = await listRoute.GET(request(owner), rootContext()); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return response.json() as Promise<EtsyOrderList>; }
  async function get(orderId: string) { const response = await detailRoute.GET(request(owner, "/" + orderId), orderContext(orderId)); assert.equal(response.status, 200); return response.json() as Promise<EtsyOrderDetail>; }
  async function job(jobId: string) { const response = await jobRoute.GET(request(owner, "/jobs/" + jobId), jobContext(jobId)); assert.equal(response.status, 200); return response.json() as Promise<EtsyReceiptJobDetail>; }
  async function enqueue(fullScan = false, requestKey = randomUUID()) { const body = { requestKey, fullScan }, response = await reconcileRoute.POST(request(owner, `/shops/${shopA.id}/reconcile`, "POST", body), shopContext()); if (response.status >= 500) await service.reconcile(owner, workspace.id, shopA.id, body); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return response.json() as Promise<EtsyReceiptJobDetail>; }
  async function drain(jobId: string, expected = "completed") { let current = await job(jobId); for (let index = 0; index < 40 && !["completed", "failed", "needs_attention"].includes(current.job.status); index++) { const due = Date.parse(String(current.job.nextAttemptAt)); if (due > clock.getTime()) clock = new Date(due); await worker().runOnce(); current = await job(jobId); } assert.equal(current.job.status, expected, JSON.stringify(current.job)); return current; }
  async function refreshCurrent(receiptId: string) { const queued = await service.refreshCurrentReceipt(owner, workspace.id, shopA.id, { receiptId, requestKey: randomUUID() }); await drain(queued.job.id); return queued; }
  async function receiptOrder(receiptId: string) { const row = (await list()).orders.find((candidate) => candidate.receiptId === receiptId); assert.ok(row, `Receipt ${receiptId} has one canonical order.`); return get(row.id); }
  function copyReceipt(id: string, sku = retained.a4.sku) { return etsyRawReceipt({ id, updated: Math.floor(clock.getTime() / 1000) - 30, transactions: [etsyRawTransaction({ id: String(Number(id) + 10_000_000), receiptId: id, sku, quantity: 1 })] }); }
  let firstOrderId = "", lastSuccess = "";

  await t.test("duplicate enqueue and concurrent workers reconcile one paid receipt into one order and two exact purchased lines", async () => {
    assert.equal((await list()).orders.length, 0); assert.equal((await list()).shops.find((row) => row.id === shopA.id)!.lastSuccessfulReconciliation, null);
    const key = randomUUID(), [first, second] = await Promise.all([enqueue(true, key), enqueue(true, key)]); assert.equal(first.job.id, second.job.id); assert.equal(first.job.status, "queued");
    const third = await enqueue(true); assert.equal(third.job.id, first.job.id); await Promise.all([worker().runOnce(), worker().runOnce()]); await drain(first.job.id);
    const current = await receiptOrder(receiptFixtureIds.receipt); firstOrderId = current.order.id;
    assert.equal(await database.prisma.order.count({ where: { workspaceId: workspace.id } }), 1); assert.equal(await database.prisma.etsyOrderReceipt.count(), 1); assert.equal(await database.prisma.etsyOrderTransaction.count(), 2); assert.equal(current.lines.length, 2); assert.equal(current.order.shopId, shopA.id); assert.equal(current.receipt?.receiptId, receiptFixtureIds.receipt); assert.equal(current.receipt?.countryIso, "GB");
    assert.deepEqual(current.lines.map((line) => [line.transactionId, line.quantity, line.variantId, line.price.decimal]).sort(), [[receiptFixtureIds.kingfisherTransaction, 2, retained.a4.id, "20"], [receiptFixtureIds.botanicalTransaction, 1, retained.botanicalVariant.id, "15"]].sort());
    assert.ok(current.lines.every((line) => line.mappingStatus === "matched")); assert.equal(current.order.total?.decimal, "58");
    const shop = (await list()).shops.find((row) => row.id === shopA.id)!; assert.ok(shop.lastSuccessfulReconciliation); lastSuccess = String(shop.lastSuccessfulReconciliation); assert.equal((await list()).shops.find((row) => row.id === shopB.id)?.lastSuccessfulReconciliation ?? null, null);
    const repeat = await enqueue(true); await drain(repeat.job.id); assert.equal((await receiptOrder(receiptFixtureIds.receipt)).order.id, firstOrderId); assert.equal(await database.prisma.order.count(), 1);
  });

  await t.test("same-SKU transactions remain separate; unmatched lines stay visible without granting supplier readiness", async () => {
    const id = "32100002", same = etsyRawReceipt({ id, transactions: [etsyRawTransaction({ id: "42100003", receiptId: id, quantity: 1 }), etsyRawTransaction({ id: "42100004", receiptId: id, quantity: 3 })] });
    const legacyId = "32100003", unmatched = etsyRawReceipt({ id: legacyId, transactions: [etsyRawTransaction({ id: "42100005", receiptId: legacyId, listingId: receiptFixtureIds.legacyListing, productId: receiptFixtureIds.legacyVariation, sku: "UNKNOWN-RECEIPT-SKU", quantity: 1 })] });
    connection.setRows([...connection.rows(), same, unmatched]); await refreshCurrent(id); await refreshCurrent(legacyId);
    const current = await receiptOrder(id); assert.equal(current.lines.length, 2); assert.deepEqual(current.lines.map((line) => line.transactionId).sort(), ["42100003", "42100004"]); assert.equal(current.lines.reduce((sum, line) => sum + line.quantity, 0), 4);
    const unresolved = await receiptOrder(legacyId); assert.equal(unresolved.lines.length, 1); assert.equal(unresolved.order.unmatchedCount, 1); assert.equal(unresolved.lines[0].variantId, null); assert.ok(unresolved.lines[0].mappingReason); assert.equal(await database.prisma.supplierVariantMapping.count(), 0);
  });

  await t.test("an older paid wake-up fetches current canceled/refunded state and never uncancels the existing order", async () => {
    const rows = connection.rows(), index = rows.findIndex((row) => String(row.receipt_id) === receiptFixtureIds.receipt); rows[index] = etsyRawReceipt({ status: "canceled", updated: 1796285900, refunded: true }); connection.setRows(rows);
    await refreshCurrent(receiptFixtureIds.receipt); const canceled = await get(firstOrderId); assert.equal(canceled.receipt?.isPaid, true); assert.equal(canceled.receipt?.refunds.length, 1); assert.match(canceled.order.status, /cancel|refund/u); const history = canceled.history.length;
    await refreshCurrent(receiptFixtureIds.receipt); const again = await get(firstOrderId); assert.equal(again.order.status, canceled.order.status); assert.equal(again.order.id, firstOrderId); assert.equal(again.history.length, history, "The same current receipt is idempotent even when an older notification triggers another fetch.");
    const forbiddenPayload = await refreshRoute.POST(request(owner, `/${firstOrderId}/refresh`, "POST", { requestKey: randomUUID(), isPaid: true, status: "paid", updatedTimestamp: 1 }), orderContext(firstOrderId)); assert.equal(forbiddenPayload.status, 400);
  });

  await t.test("changed transaction identity and zero canceled quantity retain a persistent review hold and the original purchase mapping; partial refund is distinct", async () => {
    const before = await get(firstOrderId), original = before.lines.find((line) => line.transactionId === receiptFixtureIds.kingfisherTransaction)!; assert.ok(original.mappingSnapshot); const originalMapping = structuredClone(original.mappingSnapshot);
    const rows = connection.rows(), index = rows.findIndex((row) => String(row.receipt_id) === receiptFixtureIds.receipt), changed = etsyRawTransaction({ id: receiptFixtureIds.kingfisherTransaction, listingId: receiptFixtureIds.botanicalListing, productId: receiptFixtureIds.kingfisherA3, sku: retained.a3.sku, quantity: 0, title: "Changed source identity requiring human review" });
    rows[index] = etsyRawReceipt({ status: "canceled", updated: 1796286000, refunded: true, transactions: [changed, rows[index].transactions[1]] }); connection.setRows(rows); await refreshCurrent(receiptFixtureIds.receipt);
    for (let repeat = 0; repeat < 2; repeat++) { const current = await get(firstOrderId), held = current.lines.find((line) => line.transactionId === receiptFixtureIds.kingfisherTransaction)!; assert.equal(held.quantity, 0); assert.equal(held.originalQuantity, 2); assert.equal(held.mappingStatus, "needs_review"); assert.deepEqual(held.mappingSnapshot, originalMapping); assert.equal(held.variantId, retained.a4.id); assert.match(current.order.status, /cancel/u); await refreshCurrent(receiptFixtureIds.receipt); }
    const retainedLine = await database.prisma.etsyOrderTransaction.findFirstOrThrow({ where: { transactionId: receiptFixtureIds.kingfisherTransaction } }); assert.equal((retainedLine.originalSnapshot as { quantity: number }).quantity, 2); assert.equal((retainedLine.originalSnapshot as { productId: string }).productId, receiptFixtureIds.kingfisherA4);
    const updated = connection.rows(), partialIndex = updated.findIndex((row) => String(row.receipt_id) === "32100002"); updated[partialIndex] = etsyRawReceipt({ id: "32100002", updated: 1796286100, refunded: true, transactions: updated[partialIndex].transactions }); connection.setRows(updated); await refreshCurrent("32100002"); assert.equal((await receiptOrder("32100002")).order.status, "partially_refunded");
  });

  await t.test("unpaid receipts wait for payment while later paid observations create exactly one order", async () => {
    const id = "32100004", unpaid = etsyRawReceipt({ id, paid: false, status: "open", transactions: [etsyRawTransaction({ id: "42100006", receiptId: id, quantity: 1 })] }); connection.setRows([...connection.rows(), unpaid]); await refreshCurrent(id); assert.ok(!(await list()).orders.some((row) => row.receiptId === id));
    const rows = connection.rows(); rows[rows.length - 1] = { ...unpaid, is_paid: true, status: "paid", update_timestamp: unpaid.update_timestamp + 10, updated_timestamp: unpaid.updated_timestamp + 10 }; connection.setRows(rows); await refreshCurrent(id); const paid = await receiptOrder(id); assert.equal(paid.lines.length, 1); await refreshCurrent(id); assert.equal((await receiptOrder(id)).order.id, paid.order.id);
  });

  await t.test("a failed second transaction insert rolls back the receipt, canonical order, first line and observation together", async () => {
    const id = "32100050", receipt = etsyRawReceipt({ id, transactions: [etsyRawTransaction({ id: "42100050", receiptId: id, quantity: 1 }), etsyRawTransaction({ id: "42100051", receiptId: id, quantity: 2 })] }); connection.setRows([...connection.rows(), receipt]);
    const before = { orders: await database.prisma.order.count(), receipts: await database.prisma.etsyOrderReceipt.count(), lines: await database.prisma.etsyOrderTransaction.count(), observations: await database.prisma.etsyReceiptObservation.count() };
    await database.pool.query("CREATE FUNCTION pp031_fixture_interrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.transaction_id='42100051' THEN RAISE EXCEPTION 'Disposable interrupted transaction fixture'; END IF; RETURN NEW; END $$");
    await database.pool.query("CREATE TRIGGER pp031_fixture_interrupt BEFORE INSERT ON etsy_order_transactions FOR EACH ROW EXECUTE FUNCTION pp031_fixture_interrupt()");
    const queued = await service.refreshCurrentReceipt(owner, workspace.id, shopA.id, { receiptId: id, requestKey: randomUUID() });
    try { await drain(queued.job.id, "failed"); assert.deepEqual({ orders: await database.prisma.order.count(), receipts: await database.prisma.etsyOrderReceipt.count(), lines: await database.prisma.etsyOrderTransaction.count(), observations: await database.prisma.etsyReceiptObservation.count() }, before); }
    finally { await database.pool.query("DROP TRIGGER pp031_fixture_interrupt ON etsy_order_transactions"); await database.pool.query("DROP FUNCTION pp031_fixture_interrupt()"); }
    await service.retry(owner, workspace.id, queued.job.id, { requestKey: randomUUID() }); await drain(queued.job.id); assert.equal((await receiptOrder(id)).lines.length, 2); assert.equal(await database.prisma.order.count(), before.orders + 1);
    const line = await database.prisma.etsyOrderTransaction.findFirstOrThrow({ where: { transactionId: "42100050" } }); await assert.rejects(database.prisma.etsyOrderTransaction.create({ data: { ...line, id: randomUUID(), price: line.price as Prisma.InputJsonValue, shippingCost: line.shippingCost === null ? Prisma.DbNull : line.shippingCost as Prisma.InputJsonValue, variations: line.variations as Prisma.InputJsonValue, productData: line.productData as Prisma.InputJsonValue, originalSnapshot: line.originalSnapshot as Prisma.InputJsonValue, currentSnapshot: line.currentSnapshot as Prisma.InputJsonValue, mappingSnapshot: line.mappingSnapshot === null ? Prisma.DbNull : line.mappingSnapshot as Prisma.InputJsonValue } })); assert.equal(await database.prisma.etsyOrderTransaction.count({ where: { transactionId: "42100050" } }), 1, "The database rejects a duplicate external transaction even outside the service.");
    const indexes = (await database.pool.query("SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname IN ('etsy_order_receipts_external_key','etsy_order_transactions_external_key')")).rows; assert.equal(indexes.length, 2); for (const index of indexes) assert.match(String(index.indexdef), /CREATE UNIQUE INDEX/u);
  });

  await t.test("page failures retain only committed checkpoints and the last complete reconciliation; retry recovers every later receipt once", async () => {
    clock = new Date(clock.getTime() + 60_000); const extra = Array.from({ length: 5 }, (_, index) => copyReceipt(String(32100101 + index))); connection.setRows([...connection.rows(), ...extra]); connection.failPage(2, 503);
    const queued = await enqueue(true); await worker().runOnce(); const page = await job(queued.job.id); assert.equal(page.job.nextOffset, 2); assert.equal(page.job.pageCount, 1); const processed = page.job.processedCount;
    await worker().runOnce(); const failed = await job(queued.job.id); assert.equal(failed.job.status, "failed"); assert.equal(failed.job.nextOffset, 2); assert.equal(failed.job.processedCount, processed); assert.equal(String((await list()).shops.find((row) => row.id === shopA.id)!.lastSuccessfulReconciliation), lastSuccess);
    const response = await retryRoute.POST(request(owner, `/jobs/${queued.job.id}/retry`, "POST", { requestKey: randomUUID() }), jobContext(queued.job.id)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); await drain(queued.job.id);
    for (const row of extra) { const current = await receiptOrder(String(row.receipt_id)); assert.equal(current.lines.length, 1); }
    const listed = await list(); assert.equal(new Set(listed.orders.map((row) => row.receiptId)).size, listed.orders.length); lastSuccess = String(listed.shops.find((row) => row.id === shopA.id)!.lastSuccessfulReconciliation);
    connection.failPage(0, 429); const limited = await enqueue(true); await drain(limited.job.id, "failed"); assert.equal(String((await list()).shops.find((row) => row.id === shopA.id)!.lastSuccessfulReconciliation), lastSuccess); assert.ok((await job(limited.job.id)).job.lastError);
    await service.retry(owner, workspace.id, limited.job.id, { requestKey: randomUUID() }); await drain(limited.job.id);
  });

  await t.test("every API and direct read rechecks owner authority; membership, Admin and another shop grant no buyer-order access", async () => {
    const queued = await enqueue(true); await drain(queued.job.id);
    for (const person of [null, operator, reviewer, stranger, admin]) { const status = person ? 403 : 401;
      for (const response of [await listRoute.GET(request(person), rootContext()), await detailRoute.GET(request(person, "/" + firstOrderId), orderContext(firstOrderId)), await jobRoute.GET(request(person, "/jobs/" + queued.job.id), jobContext(queued.job.id)), await reconcileRoute.POST(request(person, `/shops/${shopA.id}/reconcile`, "POST", { requestKey: randomUUID() }), shopContext()), await refreshRoute.POST(request(person, `/${firstOrderId}/refresh`, "POST", { requestKey: randomUUID() }), orderContext(firstOrderId)), await retryRoute.POST(request(person, `/jobs/${queued.job.id}/retry`, "POST", { requestKey: randomUUID() }), jobContext(queued.job.id))]) assert.equal(response.status, status, JSON.stringify(await response.clone().json()));
    }
    const foreign = await detailRoute.GET(request(stranger, "/" + firstOrderId, "GET", undefined, foreignWorkspace.id), orderContext(firstOrderId, foreignWorkspace.id)); assert.equal(foreign.status, 404);
    const wrongShop = await reconcileRoute.POST(request(owner, `/shops/${actors.foreignShop.id}/reconcile`, "POST", { requestKey: randomUUID() }), shopContext(actors.foreignShop.id)); assert.ok([404, 409].includes(wrongShop.status), "A foreign shop cannot provide an authorised connection in this workspace.");
    const wrongOrigin = await reconcileRoute.POST(request(owner, `/shops/${shopA.id}/reconcile`, "POST", { requestKey: randomUUID() }, workspace.id, "https://other.example.test"), shopContext()); assert.equal(wrongOrigin.status, 403);
    await database.prisma.user.update({ where: { id: owner.id }, data: { banned: true } }); assert.equal((await detailRoute.GET(request(owner, "/" + firstOrderId), orderContext(firstOrderId))).status, 403); await database.prisma.user.update({ where: { id: owner.id }, data: { banned: false } });
  });

  await t.test("queued and already-running work loses authority immediately after grant removal or owner revocation", async () => {
    const queued = await enqueue(true), calls = connection.calls.length; connection.configuration.deployment.approvedScopes = ["shops_r", "listings_r"]; await drain(queued.job.id, "failed"); assert.equal(connection.calls.length, calls, "An app without receipt permission makes no provider operation."); connection.configuration.deployment.approvedScopes.push("transactions_r");
    const freshId = "32100999", fresh = copyReceipt(freshId); connection.setRows([fresh, ...connection.rows()]); const running = await enqueue(true), gate = connection.blockReceiptPage(0), pending = worker().runOnce(); await gate.started; await database.prisma.user.update({ where: { id: owner.id }, data: { banned: true } }); gate.release(); await pending; await database.prisma.user.update({ where: { id: owner.id }, data: { banned: false } });
    assert.ok(!(await list()).orders.some((row) => row.receiptId === freshId)); assert.equal((await job(running.job.id)).job.status, "failed");
    const reduced = await enqueue(true); connection.setGranted(false); await connection.expireCredential(); const reads = connection.calls.filter((call) => call.path.includes("/receipts")).length; await drain(reduced.job.id, "failed"); assert.equal(connection.calls.filter((call) => call.path.includes("/receipts")).length, reads, "A refreshed token without transactions_r cannot read or persist another receipt.");
  });

  await t.test("safe DTOs and all persisted receipt evidence exclude buyer PII, raw payloads and credentials, with zero marketplace or supplier writes", async () => {
    const publicData = JSON.stringify({ list: await list(), order: await get(firstOrderId) }); const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE '%receipt%' OR table_schema='public' AND table_name LIKE '%etsy_order%' ORDER BY table_name")).rows.map((row) => String(row.table_name));
    let stored = ""; for (const table of tables) stored += JSON.stringify((await database.pool.query(`SELECT to_jsonb(record) AS value FROM "${table}" record`)).rows);
    for (const sentinel of [...receiptPrivateSentinels, "PRIVATE_SECOND_ADDRESS", "PRIVATE_POSTCODE", "PRIVATE_CITY", "fixture-receipt-access", "fixture-receipt-refresh"]) { assert.ok(!publicData.includes(sentinel), sentinel); assert.ok(!stored.includes(sentinel), sentinel); }
    assert.ok(connection.calls.filter((call) => !call.path.endsWith("/oauth/token")).every((call) => call.method === "GET")); assert.equal(outbound.length, 0); assert.equal(await database.prisma.supplierVariantMapping.count(), 0); assert.equal(await database.prisma.orderLine.count(), 0, "Legacy bundle snapshots are a distinct model, never invented for ordinary Etsy transactions.");
  });
});
