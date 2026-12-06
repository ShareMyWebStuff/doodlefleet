import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Genuine catalogue/receipt history in disposable PostgreSQL; no live providers. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:order-readiness -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database;
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live network calls are disabled in the readiness fixture."); };
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, { readyOrderReadinessCatalogue, readinessFixtureIds }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"), import("../tests/helpers/order-readiness-fixtures.ts"),
    ]);
    console.log("Preparing disposable order-readiness data. Live Etsy, R2, supplier and payment calls are disabled.");
    database = await createTestDatabase();
    const { owner, stranger, workspace, shopA } = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(36).toString("base64url"));
    const now = () => new Date("2026-12-03T12:00:00Z"), fixture = await readyOrderReadinessCatalogue({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage(), now }, shopA.id);
    const service = fixture.readinessService, orderId = fixture.order.order.id, nursery = (data) => data.lines.find((line) => line.transactionId === readinessFixtureIds.nurseryTransaction);
    let data = await service.get(owner, workspace.id, orderId);
    assert.equal(data.lines.find((line) => line.transactionId === readinessFixtureIds.kingfisherTransaction).ready, true);
    assert.deepEqual(nursery(data).blockers.map((item) => item.code).sort(), ["buyer_wording", "supplier_mapping"]);
    console.log("1. Paid Kingfisher line is Ready. The nursery line has two assigned holds: missing wording and missing supplier mapping. Supplier progress remains Not submitted.");

    await fixture.mapNursery();
    for (let pass = 0; pass < 2; pass++) data = await service.get(owner, workspace.id, orderId);
    assert.deepEqual(nursery(data).holds.filter((item) => item.status === "open").map((item) => item.code), ["buyer_wording"]);
    console.log("2. Mapping corrected; two refreshes preserve exactly one wording hold and the mapping resolution history.");

    data = await service.saveBuyer(owner, workspace.id, orderId, { ...fixture.buyer, expectedEvidenceId: data.buyer.id, personalisation: { [readinessFixtureIds.nurseryTransaction]: "\u00c9lodie-Rose" }, reference: "Buyer confirmed the exact accented name in this local fixture.", requestKey: randomUUID() });
    assert.deepEqual(nursery(data).blockers.map((item) => item.code), ["buyer_proof"]);
    const line = nursery(data), proof = { policyVersionId: line.personalisation.versionId, inputFingerprint: line.personalisation.inputFingerprint, evidence: "Fixture buyer explicitly approved this exact wording externally; no buyer message was sent.", approvedAt: now().toISOString(), confirmed: true, requestKey: randomUUID() };
    data = await service.recordProof(owner, workspace.id, orderId, line.id, proof);
    await service.recordProof(owner, workspace.id, orderId, line.id, proof);
    assert.equal(nursery(data).proofHistory.length, 1); assert.equal(data.ready, true);
    console.log("3. Valid wording reveals the purchase-time buyer-proof requirement. Recording the buyer's explicit approval once makes both lines Ready; retry retains one evidence record.");

    const rows = fixture.connection.rows(), source = rows.find((row) => String(row.receipt_id) === readinessFixtureIds.receipt);
    Object.assign(source, { status: "canceled", update_timestamp: source.update_timestamp + 100, updated_timestamp: source.updated_timestamp + 100 });
    fixture.connection.setRows(rows); await fixture.ingest();
    data = await service.get(owner, workspace.id, orderId);
    assert.equal(data.paymentStatus, "cancelled"); assert.ok(data.lines.every((item) => !item.ready && item.blockers.some((blocker) => blocker.code === "cancelled")));
    await fixture.ingest(); assert.equal((await service.releaseEligibility(owner, workspace.id, orderId)).eligible, false);
    await assert.rejects(() => service.get(stranger, workspace.id, orderId), (error) => error.status === 403);
    assert.ok(fixture.connection.calls.filter((call) => !call.path.endsWith("/oauth/token")).every((call) => call.method === "GET"));
    assert.ok(fixture.supplierCalls.every((call) => call.method === "GET"));
    console.log("4. Cancellation blocks every line and a notification retry cannot clear it. Another seller is denied. No supplier order was submitted and no money moved.");
  } catch {
    console.error("The disposable readiness fixture failed. Run the focused order-readiness tests for diagnostics; private buyer evidence and credentials are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable readiness data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Readiness fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
