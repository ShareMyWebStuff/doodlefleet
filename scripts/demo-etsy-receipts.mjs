import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Disposable real-database workflow, including actual encrypted consent and mock GET responses. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:etsy-receipts -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database;
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live network calls are disabled in the receipt fixture."); };
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, fixtures, { createEtsyReceiptService }, { createEtsyReceiptWorker }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"), import("../tests/helpers/etsy-receipt-fixtures.ts"), import("../lib/etsy-receipts/service.ts"), import("../lib/etsy-receipts/worker.ts"),
    ]);
    console.log("Preparing disposable receipt fixtures. Live Etsy, supplier, carrier, payment and R2 calls are disabled.");
    database = await createTestDatabase();
    const { owner, stranger, workspace, shopA } = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(36).toString("base64url"));
    let instant = new Date("2026-12-03T12:00:00Z"); const now = () => new Date(instant), seconds = () => Math.floor(instant.getTime() / 1000);
    const catalogue = await fixtures.readyEtsyReceiptCatalogue({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage(), now }, shopA.id);
    const initial = fixtures.etsyRawReceipt({ updated: seconds() - 60 });
    const remote = await fixtures.etsyReceiptConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, now }, catalogue.connection, [initial]);
    const configuration = { database: database.prisma, withSession: remote.withSession, checkConnection: (actor, wid, shop) => remote.connection.assertReceiptReadAllowed(actor, wid, shop), now, scheduleEnabled: false };
    const service = createEtsyReceiptService(configuration), worker = () => createEtsyReceiptWorker({ ...configuration, pageSize: 2, maxAttempts: 1, retryDelayMs: 1 });
    async function drain(jobId) {
      for (let pass = 0; pass < 30; pass++) {
        const state = await service.job(owner, workspace.id, jobId);
        if (["completed", "failed", "needs_attention"].includes(state.job.status)) return state;
        instant = new Date(Math.max(instant.getTime() + 1, new Date(state.job.nextAttemptAt).getTime() + 1));
        await worker().runOnce();
      }
      throw new Error("The bounded receipt fixture did not converge.");
    }
    const input = { requestKey: randomUUID() }, [first, duplicate] = await Promise.all([service.reconcile(owner, workspace.id, shopA.id, input), service.reconcile(owner, workspace.id, shopA.id, input)]);
    assert.equal(first.job.id, duplicate.job.id);
    await Promise.all([worker().runOnce(), worker().runOnce()]); assert.equal((await drain(first.job.id)).job.status, "completed");
    let orders = await service.list(owner, workspace.id), original = orders.orders.find((order) => order.receiptId === fixtures.receiptFixtureIds.receipt); assert.ok(original);
    let detail = await service.get(owner, workspace.id, original.id); assert.equal(orders.total, 1); assert.equal(detail.lines.length, 2); assert.deepEqual(detail.lines.map((line) => line.quantity).sort(), [1, 2]);
    console.log("1. Concurrent requests and two workers converged on one paid receipt and two exact Kingfisher/Botanical lines, with quantities two and one.");

    const lastSuccess = new Date(orders.shops.find((shop) => shop.id === shopA.id).lastSuccessfulReconciliation).getTime();
    instant = new Date(instant.getTime() + 60_000);
    const second = fixtures.etsyRawReceipt({ id: "32100002", updated: seconds() - 30, transactions: [fixtures.etsyRawTransaction({ id: "42100003", receiptId: "32100002", quantity: 1 })] });
    const missed = fixtures.etsyRawReceipt({ id: "32100003", updated: seconds() - 10, transactions: [fixtures.etsyRawTransaction({ id: "42100004", receiptId: "32100003", listingId: fixtures.receiptFixtureIds.legacyListing, productId: "99999991", sku: "UNMATCHED-LEGACY-PRINT", quantity: 1 })] });
    remote.setRows([initial, second, missed]); remote.failPage(2, 429, 1);
    const interrupted = await service.reconcile(owner, workspace.id, shopA.id, { requestKey: randomUUID() });
    const failed = await drain(interrupted.job.id); assert.equal(failed.job.status, "failed");
    orders = await service.list(owner, workspace.id); assert.equal(new Date(orders.shops.find((shop) => shop.id === shopA.id).lastSuccessfulReconciliation).getTime(), lastSuccess); assert.equal(orders.orders.some((order) => order.receiptId === "32100003"), false);
    console.log("2. A fixture rate limit interrupted the final page. Earlier receipts and their page checkpoint persisted; the missing receipt was not invented and last-success stayed unchanged.");
    instant = new Date(Math.max(instant.getTime() + 2000, new Date(failed.job.nextAttemptAt).getTime() + 1));
    await service.retry(owner, workspace.id, failed.job.id, { requestKey: randomUUID() }); assert.equal((await drain(failed.job.id)).job.status, "completed");
    orders = await service.list(owner, workspace.id); assert.equal(orders.total, 3); const recovered = orders.orders.find((order) => order.receiptId === "32100003"); assert.ok(recovered); const unmatched = await service.get(owner, workspace.id, recovered.id); assert.equal(unmatched.lines.length, 1); assert.equal(unmatched.lines[0].mappingStatus, "unmatched"); assert.equal(unmatched.lines[0].externalVariationId, "99999991");
    console.log("3. Resuming the same saved job recovered the missed receipt exactly once. Its unmatched variation and original identifiers remain visible for later catalogue review.");

    instant = new Date(instant.getTime() + 60_000); const canceled = fixtures.etsyRawReceipt({ updated: seconds() - 1, paid: false, status: "canceled", transactions: [] });
    remote.setRows([canceled, second, missed]); const cancellation = await service.refreshCurrentReceipt(owner, workspace.id, shopA.id, { receiptId: fixtures.receiptFixtureIds.receipt, requestKey: randomUUID() }); assert.equal((await drain(cancellation.job.id)).job.status, "completed");
    // An old paid notification is only a hint: the same entry point fetches the current receipt again.
    const replay = await service.refreshCurrentReceipt(owner, workspace.id, shopA.id, { receiptId: fixtures.receiptFixtureIds.receipt, requestKey: randomUUID() }); assert.equal((await drain(replay.job.id)).job.status, "completed");
    detail = await service.get(owner, workspace.id, original.id); assert.equal(detail.order.status, "cancelled"); assert.equal(detail.lines.length, 2);
    await assert.rejects(() => service.get(stranger, workspace.id, original.id), (error) => error.status === 403);
    assert.ok(remote.calls.every((call) => call.method === "GET"));
    console.log("4. Cancellation followed by an older paid-notification replay stays cancelled after fetching current Etsy state. Both original lines remain; another workspace cannot read them.");
    console.log("Receipt recovery fixture passed. No supplier order, charge or live Etsy write occurred.");
  } catch {
    console.error("The disposable receipt fixture failed. Run the focused etsy-receipt tests for diagnostics; private receipt data and credentials are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable receipt data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Receipt fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
