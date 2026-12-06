import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { createEtsyReceiptService } from "../lib/etsy-receipts/service";
import { createEtsyReceiptWorker, EtsyReceiptWorkerCrash } from "../lib/etsy-receipts/worker";
import { EtsyConfigurationError } from "../lib/etsy/config";
import { EtsyCredentialError } from "../lib/etsy/crypto";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors } from "./helpers/listing-editor-fixtures";
import { etsyImportConnectionFixture } from "./helpers/etsy-import-fixtures";
import { readyEtsyReceiptCatalogue, etsyReceiptConnectionFixture, etsyRawReceipt, etsyRawTransaction, receiptFixtureIds } from "./helpers/etsy-receipt-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

register(new URL("./helpers/etsy-receipt-runtime-loader.mjs", import.meta.url));

test("PP031 worker restarts, changing verification windows and bounded scheduling retain durable progress", async (t) => {
  const { etsyReceiptApiError } = await import("../lib/etsy-receipts/http");
  const database = await createTestDatabase(), keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], saved = Object.fromEntries(keys.map((key) => [key, process.env[key]])), originalFetch = globalThis.fetch, baseURL = "https://doodlefleet.example.test", secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await database.close(); for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const { owner, workspace, shopA } = await listingEditorActors(database, baseURL, secret);
  let clock = new Date("2026-12-03T10:00:00Z"); const now = () => clock;
  const context = { database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage(), now }, retained = await readyEtsyReceiptCatalogue(context, shopA.id), remote = await etsyReceiptConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, now }, retained.connection);
  const outbound: string[] = []; globalThis.fetch = async (input) => { outbound.push(input instanceof Request ? input.url : String(input)); throw new Error("Receipt recovery tests never contact a live marketplace or supplier."); };
  const configuration = { database: database.prisma, withSession: remote.withSession, checkConnection: (actor: Parameters<typeof remote.connection.assertReceiptReadAllowed>[0], wid: string, shopId: string) => remote.connection.assertReceiptReadAllowed(actor, wid, shopId), now, scheduleEnabled: false }, service = createEtsyReceiptService(configuration), worker = () => createEtsyReceiptWorker({ ...configuration, pageSize: 2, leaseMs: 1000, retryDelayMs: 0 });
  async function job(id: string) { return service.job(owner, workspace.id, id); }
  async function drain(id: string) { let current = await job(id); for (let pass = 0; pass < 30 && current.job.status === "queued"; pass++) { await worker().runOnce(); current = await job(id); } assert.equal(current.job.status, "completed", JSON.stringify(current.job)); return current; }
  let initialOrderId = "", successfulAt = "";

  await t.test("a crash after receipt commit but before page checkpoint reclaims both durable leases without duplicate orders, lines or history", async () => {
    const queued = await service.reconcile(owner, workspace.id, shopA.id, { requestKey: randomUUID(), fullScan: true });
    const interrupted = createEtsyReceiptWorker({ ...configuration, pageSize: 2, leaseMs: 1000, retryDelayMs: 0, hooks: { afterReceipt: async () => { throw new EtsyReceiptWorkerCrash(); } } });
    await assert.rejects(interrupted.runOnce(), EtsyReceiptWorkerCrash);
    const stopped = await job(queued.job.id); assert.equal(stopped.job.status, "running"); assert.equal(stopped.job.nextOffset, 0); assert.equal(stopped.job.pageCount, 0); assert.equal((await database.prisma.etsyReceiptCursor.findUniqueOrThrow({ where: { shopId: shopA.id } })).lastSuccessfulReconciliation, null);
    const receipt = await database.prisma.etsyOrderReceipt.findFirstOrThrow({ where: { receiptId: receiptFixtureIds.receipt } }); initialOrderId = receipt.orderId;
    assert.equal(await database.prisma.order.count(), 1); assert.equal(await database.prisma.etsyOrderTransaction.count(), 2); assert.equal(await database.prisma.etsyReceiptObservation.count(), 1);
    // A hard process exit would not run the provider wrapper's cleanup. Keep
    // that abandoned lease too, so recovery must use the current durable guard.
    await database.prisma.etsyShopConnection.update({ where: { shopId: shopA.id }, data: { operationId: randomUUID(), operationExpiresAt: new Date(clock.getTime() + 500) } });
    clock = new Date(clock.getTime() + 1001); await worker().runOnce(); await drain(queued.job.id);
    assert.equal((await database.prisma.etsyOrderReceipt.findFirstOrThrow({ where: { receiptId: receiptFixtureIds.receipt } })).orderId, initialOrderId); assert.equal(await database.prisma.order.count(), 1); assert.equal(await database.prisma.etsyOrderTransaction.count(), 2); assert.equal(await database.prisma.etsyReceiptObservation.count(), 1);
    assert.ok(await database.prisma.etsyConnectionEvent.findFirst({ where: { shopId: shopA.id, event: "receipts_lease_reclaimed" } })); successfulAt = String((await database.prisma.etsyReceiptCursor.findUniqueOrThrow({ where: { shopId: shopA.id } })).lastSuccessfulReconciliation); assert.notEqual(successfulAt, "null");
  });

  await t.test("the same receipt IDs with changed modification times restart verification without advancing success, then converge on the current data", async () => {
    clock = new Date(clock.getTime() + 2000); const queued = await service.reconcile(owner, workspace.id, shopA.id, { requestKey: randomUUID(), fullScan: true }); await worker().runOnce(); const ingested = await job(queued.job.id); assert.equal(ingested.job.phase, "verifying");
    const original = remote.rows()[0], changed = etsyRawReceipt({ updated: original.update_timestamp + 10, transactions: [etsyRawTransaction({ id: receiptFixtureIds.kingfisherTransaction, quantity: 3 }), original.transactions[1]] }); remote.setRows([changed]);
    await worker().runOnce(); const restarted = await job(queued.job.id); assert.equal(restarted.job.status, "queued"); assert.equal(restarted.job.phase, "ingesting"); assert.equal(restarted.job.restartCount, 1); assert.equal(restarted.job.nextOffset, 0); assert.equal(restarted.job.errorKind, "pagination_changed");
    assert.equal(String((await database.prisma.etsyReceiptCursor.findUniqueOrThrow({ where: { shopId: shopA.id } })).lastSuccessfulReconciliation), successfulAt);
    await drain(queued.job.id); const detail = await service.get(owner, workspace.id, initialOrderId); assert.equal(detail.lines.find((line) => line.transactionId === receiptFixtureIds.kingfisherTransaction)!.quantity, 3); assert.equal(await database.prisma.order.count(), 1); assert.equal(await database.prisma.etsyOrderTransaction.count(), 2); assert.equal(await database.prisma.etsyReceiptObservation.count(), 2);
    const checkpoints = await database.prisma.etsyReceiptPage.findMany({ where: { jobId: queued.job.id }, orderBy: [{ scanEpoch: "asc" }, { phase: "asc" }] }); assert.ok(checkpoints.some((page) => page.scanEpoch === 1)); assert.ok(checkpoints.some((page) => page.scanEpoch === 2)); assert.ok((await job(queued.job.id)).job.completedAt);
  });

  for (const specimen of [{ kind: "configuration", status: 503, error: new EtsyConfigurationError("PRIVATE_ETSY_CONFIG_TOKEN=secret-fixture-value") }, { kind: "credential", status: 409, error: Object.assign(new EtsyCredentialError(), { message: "PRIVATE_ETSY_CREDENTIAL_TOKEN=secret-fixture-value" }) }]) await t.test(`${specimen.kind} failures are masked, stop after one attempt without provider calls, and resume only through an explicit retry`, async () => {
    const response = etsyReceiptApiError(specimen.error), body = await response.json() as { error: string }; assert.equal(response.status, specimen.status); assert.ok(!JSON.stringify(body).includes("PRIVATE_ETSY_")); assert.ok(!JSON.stringify(body).includes("secret-fixture-value")); assert.doesNotMatch(body.error, /could not be committed|storage/iu);
    const queued = await service.reconcile(owner, workspace.id, shopA.id, { requestKey: randomUUID(), fullScan: true }), beforeCursor = await database.prisma.etsyReceiptCursor.findUniqueOrThrow({ where: { shopId: shopA.id } }), beforeCalls = remote.calls.length, before = { orders: await database.prisma.order.count(), lines: await database.prisma.etsyOrderTransaction.count(), history: await database.prisma.etsyReceiptObservation.count() };
    const unavailable = createEtsyReceiptWorker({ ...configuration, pageSize: 2, maxAttempts: 3, retryDelayMs: 0, withSession: async () => { throw specimen.error; } });
    await unavailable.runOnce(); const stopped = await job(queued.job.id); assert.equal(stopped.job.status, "failed"); assert.equal(stopped.job.errorKind, specimen.kind); assert.equal(stopped.job.attemptCount, 1); assert.equal(stopped.job.lastError, body.error); assert.equal(stopped.job.nextOffset, 0); assert.equal(stopped.job.pageCount, 0); assert.equal(stopped.job.processedCount, 0);
    assert.equal((await unavailable.runOnce()).claimed, 0); assert.equal((await job(queued.job.id)).job.attemptCount, 1); assert.equal(remote.calls.length, beforeCalls); assert.deepEqual({ orders: await database.prisma.order.count(), lines: await database.prisma.etsyOrderTransaction.count(), history: await database.prisma.etsyReceiptObservation.count() }, before);
    const cursor = await database.prisma.etsyReceiptCursor.findUniqueOrThrow({ where: { shopId: shopA.id } }); assert.deepEqual(cursor.lastSuccessfulReconciliation, beforeCursor.lastSuccessfulReconciliation); assert.deepEqual(cursor.coveredThrough, beforeCursor.coveredThrough); assert.ok(!JSON.stringify({ stopped, cursor }).includes("PRIVATE_ETSY_"));
    await service.retry(owner, workspace.id, queued.job.id, { requestKey: randomUUID() }); await drain(queued.job.id); assert.ok(remote.calls.length > beforeCalls, "The restored actual encrypted connection performs the explicit retry."); assert.equal(await database.prisma.order.count(), before.orders);
  });

  await t.test("ten connected accounts without receipt grants cannot starve the next eligible shop during bounded scheduler ticks", async () => {
    const ungranted = new Map<string, Awaited<ReturnType<typeof etsyImportConnectionFixture>>>();
    for (let index = 0; index < 10; index++) {
      const shopId = "!receipt-ungranted-" + String(index).padStart(2, "0"); await database.prisma.shop.create({ data: { id: shopId, ownerId: owner.id, workspaceId: workspace.id, name: "Connected shop without receipt consent " + index } });
      const connection = await etsyImportConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId, externalShopId: String(10200 + index), rows: [], now }); connection.configuration.deployment.approvedScopes.push("transactions_r"); ungranted.set(shopId, connection);
    }
    clock = new Date(clock.getTime() + 16 * 60_000); const checked: string[] = [], scheduler = createEtsyReceiptWorker({ ...configuration, scheduleEnabled: true, checkConnection: async (actor, wid, shopId) => { checked.push(shopId); return (ungranted.get(shopId)?.connection ?? remote.connection).assertReceiptReadAllowed(actor, wid, shopId); } });
    assert.equal(await scheduler.scheduleDueShops(), 0); assert.equal(checked.length, 10); assert.ok(checked.every((id) => ungranted.has(id))); assert.equal(await database.prisma.etsyReceiptJob.count({ where: { shopId: { in: [...ungranted.keys()] } } }), 0);
    assert.equal(await scheduler.scheduleDueShops(), 1); assert.equal(checked[checked.length - 1], shopA.id); const scheduled = await database.prisma.etsyReceiptJob.findFirstOrThrow({ where: { shopId: shopA.id, source: "scheduled", status: "queued" } }); await drain(scheduled.id);
    assert.equal(await database.prisma.order.count(), 1); assert.equal(outbound.length, 0); assert.ok(remote.calls.filter((call) => !call.path.endsWith("/oauth/token")).every((call) => call.method === "GET"));
  });
});
