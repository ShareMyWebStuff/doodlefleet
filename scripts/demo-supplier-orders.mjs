import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Full local receipt/proof/credential path; no real supplier order or charge. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:supplier-orders -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database; const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live network calls are disabled in the supplier-order fixture."); };
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, { readySupplierOrderCatalogue }, { SupplierOrderWorkerCrash }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"), import("../tests/helpers/supplier-order-fixtures.ts"), import("../lib/supplier-orders/worker.ts"),
    ]);
    console.log("Preparing disposable supplier-order fixtures. Live PrintShrimp, Etsy, R2 and payment calls are disabled.");
    database = await createTestDatabase();
    const { owner, workspace, shopA } = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(36).toString("base64url"));
    let instant = new Date("2026-12-03T12:00:00Z"); const now = () => new Date(instant), fixture = await readySupplierOrderCatalogue({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage(), now }, shopA.id), service = fixture.supplierOrders, target = fixture.current;
    async function review(orderId) { return service.review(owner, workspace.id, orderId); }
    async function confirm(orderId) { const current = await review(orderId); return service.confirm(owner, workspace.id, orderId, { fingerprint: current.fingerprint, confirmed: true, requestKey: randomUUID() }); }
    async function settle(orderId) { for (let pass = 0; pass < 8; pass++) { const state = await review(orderId); if (state.intent && ["submitted", "needs_reconciliation", "held"].includes(state.intent.status)) return state; await fixture.worker().runOnce(); instant = new Date(instant.getTime() + 1001); } throw new Error("The bounded local supplier fixture did not settle."); }
    let data = await review(target.orderId); assert.equal(data.eligible, true); assert.equal(data.lines.length, 1); assert.equal(data.lines[0].quantity, 2); assert.equal(data.digitalLineCount, 1); assert.equal(data.lines[0].file.checksum, target.production.sha256);
    const input = { fingerprint: data.fingerprint, confirmed: true, requestKey: randomUUID() }, results = await Promise.all([service.confirm(owner, workspace.id, target.orderId, input), service.confirm(owner, workspace.id, target.orderId, input)]); assert.equal(results[0].intent.id, results[1].intent.id); const reference = results[0].intent.externalReference;
    console.log("1. Two-copy nursery print reviewed against its approved accented production file; the digital download is excluded. Double confirmation retains one intent and external reference before any supplier write.");

    await assert.rejects(fixture.worker({ hooks: { afterCreate: async () => { throw new SupplierOrderWorkerCrash(); } } }).runOnce(), SupplierOrderWorkerCrash);
    assert.equal(fixture.transport.orders.size, 1); instant = new Date(instant.getTime() + 1001); await Promise.all([fixture.worker().runOnce(), fixture.worker().runOnce()]); data = await settle(target.orderId);
    assert.equal(data.intent.status, "submitted"); const supplierId = data.intent.supplierOrderId; assert.ok(supplierId); assert.equal(fixture.transport.calls.filter((call) => call.method === "POST" && call.reference === reference).length, 1); assert.ok(fixture.delivered.every((file) => file.checksum === target.production.sha256));
    console.log("2. The worker stopped after PrintShrimp accepted the fixture order. Restart recovery looked up the same reference, retained its supplier ID and made exactly one create call. Every copy used the approved file hash.");

    assert.equal(data.intent.paymentStatus, "unpaid"); fixture.transport.pay(reference); await service.refresh(owner, workspace.id, target.orderId, { requestKey: randomUUID() }); await fixture.worker().runOnce(); data = await settle(target.orderId); assert.equal(data.intent.supplierOrderId, supplierId); assert.equal(data.intent.paymentStatus, "paid"); assert.equal((await fixture.receipts.get(owner, workspace.id, target.orderId)).receipt.isShipped, false);
    console.log("3. Supplier acceptance was unpaid. A read-only check then confirmed payment against the same supplier ID; Etsy remains undispatched. No payment API or money movement occurred.");

    const uncertain = await fixture.newOrder({ corrected: false }); data = await confirm(uncertain.orderId); const uncertainReference = data.intent.externalReference; fixture.transport.hide(uncertainReference); fixture.transport.loseNextCreateResponse(); await fixture.worker().runOnce(); instant = new Date(instant.getTime() + 1001); data = await settle(uncertain.orderId); assert.equal(data.intent.status, "needs_reconciliation");
    for (let pass = 0; pass < 2; pass++) { await service.refresh(owner, workspace.id, uncertain.orderId, { requestKey: randomUUID() }); await fixture.worker().runOnce(); } assert.equal(fixture.transport.calls.filter((call) => call.method === "POST" && call.reference === uncertainReference).length, 1);
    fixture.transport.reveal(uncertainReference); await service.refresh(owner, workspace.id, uncertain.orderId, { requestKey: randomUUID() }); await fixture.worker().runOnce(); data = await settle(uncertain.orderId); assert.equal(data.intent.status, "submitted"); assert.equal(data.intent.supplierOrderId, fixture.transport.orders.get(uncertainReference).order_id); assert.equal(fixture.transport.calls.filter((call) => call.method === "POST" && call.reference === uncertainReference).length, 1);
    console.log("4. A lost create response plus inconclusive lookup stayed Needs reconciliation across retries, without a second create. Revealing the original reference recovered that exact order. No live supplier order or charge was created.");
  } catch {
    console.error("The disposable supplier-order fixture failed. Run focused supplier-orders tests for diagnostics; private addresses, file capabilities and credentials are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable supplier-order data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Supplier fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
