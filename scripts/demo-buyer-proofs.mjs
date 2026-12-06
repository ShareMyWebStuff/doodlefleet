import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Disposable PostgreSQL, genuine retained print bytes and local notifications. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:buyer-proofs -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database;
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live network calls are disabled in the buyer-proof fixture."); };
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, { readyBuyerProofCatalogue, currentBuyerProof }, { readinessFixtureIds }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"), import("../tests/helpers/buyer-proof-fixtures.ts"), import("../tests/helpers/order-readiness-fixtures.ts"),
    ]);
    console.log("Preparing disposable buyer-proof fixtures. Live buyer messaging, Etsy, supplier, payment and R2 calls are disabled.");
    database = await createTestDatabase();
    const { owner, workspace, shopA } = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(36).toString("base64url")), store = renderFixtureStorage();
    let instant = new Date("2026-12-03T12:00:00Z"); const now = () => new Date(instant), fixture = await readyBuyerProofCatalogue({ database: database.prisma, actor: owner, workspaceId: workspace.id, store, now }, shopA.id), service = fixture.proofService;
    let detail = await fixture.generate(null); assert.equal(currentBuyerProof(detail).production.status, "queued");
    detail = await fixture.drain(); const first = currentBuyerProof(detail), firstShared = await fixture.share(detail);
    assert.equal(first.wording, "Elodie"); assert.equal((await service.publicGet(firstShared.token, fixture.lineId, first.id)).decision, null);
    console.log("1. Elodie version1 was queued, rendered by the existing worker and explicitly shared. Opening its private buyer link records no decision.");

    await service.decide(firstShared.token, fixture.lineId, first.id, { decision: "changes_requested", comment: "Please correct the accent to \u00c9lodie.", confirmed: true, requestKey: randomUUID() });
    await fixture.wording("\u00c9lodie"); detail = await fixture.generate(1, "Apply the buyer's requested accent correction."); const secondId = currentBuyerProof(detail).id;
    await assert.rejects(() => service.decide(firstShared.token, fixture.lineId, first.id, { decision: "approved", comment: "Stale version1 tab", confirmed: true, requestKey: randomUUID() }), (error) => [409, 410].includes(error.status));
    detail = await fixture.drain(); const second = currentBuyerProof(detail), secondShared = await fixture.share(detail);
    assert.equal(second.id, secondId); assert.equal(second.wording, "\u00c9lodie"); assert.notEqual(second.production.checksum, first.production.checksum);
    console.log("2. The buyer requested the accent correction. Version2 contains the corrected name; approval from the already-open version1 page is rejected.");

    const decision = { decision: "approved", comment: "The accented name is correct.", confirmed: true, requestKey: randomUUID() };
    await Promise.all([service.decide(secondShared.token, fixture.lineId, second.id, decision), service.decide(secondShared.token, fixture.lineId, second.id, decision)]);
    assert.equal(await database.prisma.buyerProofDecision.count({ where: { versionId: second.id } }), 1);
    const reference = await service.fulfilmentReference(owner, workspace.id, fixture.lineId), file = await service.productionFile(owner, workspace.id, fixture.lineId, { versionId: second.id }), actualHash = createHash("sha256").update(file.bytes).digest("hex");
    assert.equal(reference.sha256, actualHash); assert.equal(reference.versionId, second.id); assert.equal(file.sha256, actualHash); assert.equal(createHash("sha256").update(await store.storage.read(reference.reference, 100_000_000)).digest("hex"), actualHash);
    console.log("3. Approving version2 twice retained one buyer decision. The exact retrieved production bytes match the immutable fulfilment reference and SHA-256.");

    await service.reopen(owner, workspace.id, fixture.lineId, { expectedVersion: 2, reason: "Merchant recorded another buyer correction request after approval.", requestKey: randomUUID() });
    const readiness = await fixture.readinessService.get(owner, workspace.id, fixture.orderId); assert.equal(readiness.lines.find((line) => line.id === fixture.lineId).ready, false); assert.equal(readiness.lines.find((line) => line.transactionId === readinessFixtureIds.kingfisherTransaction).ready, true);
    await assert.rejects(() => service.fulfilmentReference(owner, workspace.id, fixture.lineId));
    await assert.rejects(() => fixture.generate(2, "Attempt another unagreed revision."));
    instant = new Date(instant.getTime() + 49 * 60 * 60_000); await service.processReminders(); assert.equal(fixture.notifications.size, 0);
    assert.ok(fixture.connection.calls.filter((call) => !call.path.endsWith("/oauth/token")).every((call) => call.method === "GET")); assert.ok(fixture.supplierCalls.every((call) => call.method === "GET"));
    console.log("4. Reopening immediately holds only that line, preserves its approved file/history and enforces the one-revision allowance. Decided/superseded proofs send no reminder; no supplier order or buyer message was sent.");
  } catch {
    console.error("The disposable buyer-proof fixture failed. Run the focused buyer-proofs tests for diagnostics; private wording, links and credentials are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable buyer-proof data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Buyer-proof fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
