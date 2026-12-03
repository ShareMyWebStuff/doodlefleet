import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Real disposable PostgreSQL records; external publication/order data is fixture-only. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:launch-checklist -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the PeppyPress repository root."); process.exitCode = 1; return; }
  let database;
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live network calls are disabled in the launch fixture."); };
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, { readyLaunchChecklistCatalogue, launchChecklistFixtureEvidence }, { createLaunchChecklistService }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"), import("../tests/helpers/launch-checklist-fixtures.ts"), import("../lib/launch-checklists/service.ts"),
    ]);
    console.log("Preparing a disposable Kingfisher pilot. No live Etsy, supplier, carrier, payment or R2 requests are permitted.");
    database = await createTestDatabase();
    const actors = await listingEditorActors(database, "https://peppypress.example.test", randomBytes(36).toString("base64url"));
    const { owner, workspace, shopA, stranger } = actors;
    let instant = new Date(); const now = () => new Date(instant), tick = () => { instant = new Date(instant.getTime() + 1000); };
    const catalogue = await readyLaunchChecklistCatalogue({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage(), now }, shopA.id);
    const service = createLaunchChecklistService({ database: database.prisma, now });
    let data = await service.create(owner, workspace.id, { shopId: shopA.id, publicationJobIds: [catalogue.published.job.id], requestKey: randomUUID() });
    const id = data.pilot.id, listingId = catalogue.pilot.listingId;
    for (const device of ["desktop", "mobile"]) { tick(); data = await service.inspect(owner, workspace.id, id, { listingId, device, url: catalogue.pilot.listingUrl, hero: "correct", price: "correct", variants: "correct", outcome: "passed", notes: `Local fixture ${device} buyer view: correct Kingfisher hero, GBP price and offered sizes.`, reference: `Retained local ${device} inspection evidence 030-A`, requestKey: randomUUID() }); }
    tick(); data = await service.approveSpend(owner, workspace.id, id, { route: "Merchant-permitted manual external test order", permissionReference: "Local fixture: merchant permission record 030-ROUTE", amountMinor: 1500, currency: "GBP", note: "Owner authorises only this permitted fixture route and recorded maximum; no money is moved.", requestKey: randomUUID() });
    assert.equal(data.readiness.ready, false); assert.ok(data.readiness.blockers.some((item) => /order|tracking/iu.test(item.message)));
    console.log("1. Desktop and mobile passed; GBP 15.00 test spend authorised. Sign-off remains blocked by missing actual order-to-tracking evidence.");
    const spendId = data.evidence.find((item) => item.kind === "spend").id;
    tick(); data = await service.recordOrder(owner, workspace.id, id, { listingId, spendId, orderReference: launchChecklistFixtureEvidence.orderReference, amountMinor: 1200, currency: "GBP", reference: launchChecklistFixtureEvidence.orderEvidence, placedExternally: true, requestKey: randomUUID() });
    const orderEvidenceId = data.evidence.find((item) => item.kind === "order").id;
    tick(); data = await service.recordTracking(owner, workspace.id, id, { orderEvidenceId, carrier: launchChecklistFixtureEvidence.carrier, trackingReference: launchChecklistFixtureEvidence.trackingReference, issuedAt: instant.toISOString().slice(0, 10), reference: launchChecklistFixtureEvidence.trackingEvidence, issued: true, requestKey: randomUUID() });
    tick(); data = await service.createDefect(owner, workspace.id, id, { listingId, title: "Critical wrong Kingfisher buyer price", severity: "critical", assigneeId: owner.id, nextAction: "Pause expansion, restore the approved Etsy price and recheck the live result.", requestKey: randomUUID() });
    await assert.rejects(() => service.signoff(owner, workspace.id, id, { fingerprint: data.readiness.fingerprint, note: "Attempt before the critical defect is fixed", confirmed: true, requestKey: randomUUID() }), (error) => error.status === 409 || error.status === 400);
    console.log("2. Actual fixture order and issued tracking are retained. A critical wrong-price defect blocks a direct server sign-off request.");
    const defectId = data.defects[0].id;
    tick(); data = await service.recordRecovery(owner, workspace.id, id, { defectId, pausedScope: "Expansion and further Kingfisher release paused until corrected.", restoredOnEtsy: "Fixture: restored the owner-approved GBP buyer price on the exact pilot listing.", recheckReference: "Fixture live recheck 030-RECOVERY: approved price, hero and variants match.", recheckedLive: true, requestKey: randomUUID() });
    tick(); data = await service.defectEvent(owner, workspace.id, id, defectId, { expectedVersion: data.defects.find((item) => item.id === defectId).version, status: "resolved", assigneeId: owner.id, nextAction: "Owner reviews the current pilot evidence.", resolution: "Recorded correction and passed live recheck resolve this critical price defect.", requestKey: randomUUID() });
    assert.equal(data.readiness.ready, true);
    const signoffInput = { fingerprint: data.readiness.fingerprint, note: "Owner reviewed this exact Kingfisher pilot, actual fixture tracking and completed recovery.", confirmed: true, requestKey: randomUUID() };
    const [signed, duplicate] = await Promise.all([service.signoff(owner, workspace.id, id, signoffInput), service.signoff(owner, workspace.id, id, signoffInput)]);
    assert.equal(signed.signoffs.length, 1); assert.equal(duplicate.signoffs[0].id, signed.signoffs[0].id);
    assert.equal((await service.eligibility(owner, workspace.id, id)).eligible, true);
    console.log("3. Correction, live recheck and resolution clear the blockers. Concurrent confirmation creates one exact sign-off; expansion eligibility passes after refresh.");
    data = await service.get(owner, workspace.id, id);
    tick(); data = await service.defectEvent(owner, workspace.id, id, defectId, { expectedVersion: data.defects.find((item) => item.id === defectId).version, status: "open", assigneeId: owner.id, nextAction: "Investigate the price issue seen again after sign-off.", resolution: "Fixture owner reopened the issue after a later buyer check.", requestKey: randomUUID() });
    assert.equal((await service.eligibility(owner, workspace.id, id)).eligible, false); assert.equal(data.signoffs.length, 1); assert.equal(data.signoffs[0].isCurrent, false);
    await assert.rejects(() => service.get(stranger, workspace.id, id), (error) => error.status === 403);
    console.log("4. Reopening the critical defect blocks expansion immediately and retains the earlier approval and recovery history. Another seller cannot read the evidence.");
    console.log("Launch checklist fixture passed. No purchase, charge or live Etsy change occurred.");
  } catch {
    console.error("The disposable launch fixture failed. Run the focused launch-checklist tests for diagnostics; private order evidence and credentials are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable launch data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Launch fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
