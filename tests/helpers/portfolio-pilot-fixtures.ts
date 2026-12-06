import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import type { Prisma } from "../../generated/prisma/client";
import { withWorkspaceAccess } from "../../lib/workspaces/access";
import { pilotHash, pilotMoneyMinor, type PilotRunDetail } from "../../lib/pilot-runs/policy";
import { launchSnapshot } from "../../lib/launch-checklists/data";
import { recordLaunchApprovalInTransaction } from "../../lib/launch-checklists/approval-task";
import { portfolioPilotFacts } from "../../lib/portfolio/evidence";
import type { TestDatabase } from "./database";
import type { supplierConnectionActors } from "./supplier-connection-fixtures";
import type { renderFixtureStorage } from "./render-storage";

type Input = { database: TestDatabase; people: Awaited<ReturnType<typeof supplierConnectionActors>>; store: ReturnType<typeof renderFixtureStorage>; now(): Date; tick(milliseconds?: number): void; baseURL: string; networkRequests(): number };
export type PortfolioPilotFixture = { rehearsalRunId: string; liveRunId: string; pilotId: string; normalFixtureLiveRejected: boolean; trustedSavedLiveRestoration: true; listingOrigins: number; protectedBuyerValues: string[] };
/** Restore a representative, previously accepted LIVE evidence record into an
 * isolated fixture database. This is not a live provider verification and is
 * never reachable through an application API. First, the complete rehearsal
 * uses genuine source workflows, and its attempt to claim LIVE is rejected.
 * The trusted saved-live restoration then preserves the same complete source
 * graph, immutable file hashes and exact owner approval, with trusted LIVE
 * origin seals. No source label supplied through HTTP can perform this step. */
export async function preparePortfolioPilotEvidence(input: Input): Promise<PortfolioPilotFixture> {
  const location = new URL(input.database.connectionString);
  assert.equal(location.hostname, "127.0.0.1"); assert.equal(location.pathname, "/doodlefleet_test", "A trusted saved-live fixture can target only its disposable database.");
  register(new URL("./pilot-rehearsal-runtime-loader.mjs", import.meta.url));
  const { preparePilotRehearsal } = await import("./pilot-rehearsal-fixtures"), { executePilotRehearsal } = await import("./pilot-rehearsal");
  const { owner, workspace, shopB } = input.people, clock = { advance: (milliseconds = 1001) => input.tick(milliseconds) };
  const prepared = await preparePilotRehearsal({ database: input.database.prisma, store: input.store, actor: owner, workspaceId: workspace.id, now: input.now, baseURL: input.baseURL }, shopB.id, clock);
  const spend = await prepared.launch.approveSpend(owner, workspace.id, prepared.pilot.pilot.id, { route: "Isolated saved-live pilot acceptance fixture; never a real purchase route", permissionReference: "PP061-TRUSTED-SAVED-LIVE-ROUTE", amountMinor: 100000, currency: "GBP", note: "The owner records only local illustrative route and spend evidence. No money moves.", requestKey: randomUUID() });
  const spendEvidence = spend.evidence.find((row) => row.kind === "spend"); assert.ok(spendEvidence);
  const rehearsal = await executePilotRehearsal({ ...prepared, database: input.database, actors: input.people, store: input.store, now: input.now, close: async () => {}, liveAttempts: input.networkRequests });
  assert.equal(rehearsal.run.rehearsalCompleted, true); assert.equal(rehearsal.run.liveEvidenceReady, false);
  let attemptedLive = await prepared.runs.create(owner, workspace.id, prepared.pilot.pilot.id, { mode: "live", spendEvidenceId: spendEvidence.id, requestKey: randomUUID() });
  for (const target of [rehearsal.standard, rehearsal.personalised]) attemptedLive = await prepared.runs.bind(owner, workspace.id, prepared.pilot.pilot.id, attemptedLive.run.id, { kind: target.kind, lineId: target.lineId, requestKey: randomUUID() });
  assert.equal(attemptedLive.liveEvidenceReady, false); assert.equal(attemptedLive.ready, false);
  await assert.rejects(prepared.runs.complete(owner, workspace.id, prepared.pilot.pilot.id, attemptedLive.run.id, { fingerprint: attemptedLive.fingerprint, confirmed: true, requestKey: randomUUID() }), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409));
  // Complete the ordinary PP030 inspection/order/tracking records before
  // restoring the accepted historical snapshot and its matching sign-off.
  for (const entry of prepared.pilot.pilot.entries) for (const device of ["desktop", "mobile"] as const) await prepared.launch.inspect(owner, workspace.id, prepared.pilot.pilot.id, { listingId: entry.listingId, device, url: `https://www.etsy.com/listing/${entry.externalListingId}`, hero: "correct", price: "correct", variants: "correct", outcome: "passed", notes: "Local historical saved-live fixture inspection; no external site is changed.", reference: `PP061-${device}-${entry.externalListingId}`, requestKey: randomUUID() });
  for (const target of [rehearsal.standard, rehearsal.personalised]) {
    const receipt = await input.database.prisma.etsyOrderReceipt.findFirstOrThrow({ where: { workspaceId: workspace.id, orderId: target.orderId } });
    const amountMinor = pilotMoneyMinor((receipt.totals as Record<string, unknown>).grandTotal, "GBP"); assert.notEqual(amountMinor, null);
    const before = await prepared.launch.recordOrder(owner, workspace.id, prepared.pilot.pilot.id, { listingId: target.source.draft.listing.id, spendId: spendEvidence.id, orderReference: receipt.receiptId, amountMinor, currency: "GBP", reference: `PP061-ORDER-${receipt.receiptId}`, placedExternally: true, requestKey: randomUUID() });
    const evidence = before.evidence.find((row) => row.kind === "order" && row.data.orderReference === receipt.receiptId); assert.ok(evidence);
    await prepared.launch.recordTracking(owner, workspace.id, prepared.pilot.pilot.id, { orderEvidenceId: evidence.id, carrier: "Royal Mail", trackingReference: "PILOT" + receipt.receiptId + "GB", issuedAt: input.now().toISOString().slice(0, 10), reference: `PP061-TRACKING-${receipt.receiptId}`, issued: true, requestKey: randomUUID() });
  }
  input.tick();
  const protectedBuyerValues: string[] = [];
  for (const target of [rehearsal.standard, rehearsal.personalised]) { const buyer = (await prepared.retained.readinessService.get(owner, workspace.id, target.orderId)).buyer; if (buyer) protectedBuyerValues.push(...[buyer.address.name, buyer.address.firstLine, buyer.address.postalCode, buyer.gift.message, ...Object.values(buyer.personalisation)].filter((value) => value.length > 5)); }
  const sourceCompletion = await input.database.prisma.pilotRunCompletion.findFirstOrThrow({ where: { runId: rehearsal.run.run.id }, orderBy: { createdAt: "desc" } });
  const restored = await withWorkspaceAccess(input.database.prisma, owner, workspace.id, "manage", async (tx, access) => {
    const number = (await tx.pilotRun.findFirstOrThrow({ where: { workspaceId: workspace.id, pilotId: prepared.pilot.pilot.id }, orderBy: { number: "desc" } })).number + 1;
    const person = await tx.user.findUniqueOrThrow({ where: { id: owner.id }, select: { name: true } });
    const run = await tx.pilotRun.create({ data: { workspaceId: workspace.id, pilotId: prepared.pilot.pilot.id, number, mode: "live", spendEvidenceId: spendEvidence.id, actorId: owner.id, actorName: person.name, requestKey: randomUUID(), fingerprint: pilotHash({ pilotId: prepared.pilot.pilot.id, mode: "live", spendEvidenceId: spendEvidence.id }), createdAt: input.now() } });
    const saved = structuredClone(sourceCompletion.snapshot) as unknown as { run: PilotRunDetail["run"]; journeys: PilotRunDetail["journeys"]; [key: string]: unknown };
    saved.run = { id: run.id, number, mode: "live", spendEvidenceId: spendEvidence.id, actorName: run.actorName, createdAt: run.createdAt };
    for (const journey of saved.journeys) for (const stage of journey.stages) if (stage.origin === "rehearsal") stage.origin = "live";
    const completionFingerprint = pilotHash(saved);
    await tx.pilotRunCompletion.create({ data: { workspaceId: workspace.id, runId: run.id, fingerprint: completionFingerprint, snapshot: JSON.parse(JSON.stringify(saved)) as Prisma.InputJsonValue, actorId: owner.id, actorName: run.actorName, requestKey: randomUUID(), createdAt: input.now() } });
    // Model restoration of trusted provider-origin records. The production
    // database's immutable guards remain unchanged; this test-only superuser
    // operation is constrained to the loopback disposable database above.
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    await tx.pilotEvidenceOrigin.updateMany({ where: { workspaceId: workspace.id, shopId: shopB.id }, data: { origin: "live" } });
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = origin");
    const { snapshot } = await launchSnapshot(tx, access, prepared.pilot.pilot.id);
    const restoredSnapshot = { ...snapshot, pilotJourneys: { ...(snapshot.pilotJourneys ?? {}), runId: run.id, fingerprint: completionFingerprint, liveEvidenceReady: true, liveSignoffOutstanding: false, blockers: [] } };
    const fingerprint = pilotHash(restoredSnapshot), note = "Trusted isolated saved-live restoration fixture, not live provider verification.";
    const approval = await recordLaunchApprovalInTransaction(tx, owner, access, { subjectKind: "launch_signoff", listingId: prepared.pilot.pilot.entries[0].listingId, shopId: shopB.id, checklistId: prepared.pilot.pilot.id, pilotId: prepared.pilot.pilot.id, revision: 1, fingerprint, snapshot: JSON.parse(JSON.stringify(restoredSnapshot)) as Prisma.InputJsonObject, note, at: input.now() });
    await tx.launchSignoff.create({ data: { workspaceId: workspace.id, pilotId: prepared.pilot.pilot.id, number: 1, fingerprint, snapshot: JSON.parse(JSON.stringify(restoredSnapshot)) as Prisma.InputJsonValue, approvalId: approval.approvalId, requestKey: randomUUID(), actorId: owner.id, actorName: run.actorName, note, createdAt: input.now() } });
    return run;
  });
  const facts = await withWorkspaceAccess(input.database.prisma, owner, workspace.id, "manage", (tx, access) => portfolioPilotFacts(tx, access, restored.id));
  assert.ok(facts?.completionValid); assert.ok(facts.signoffValid); assert.equal(facts.serviceChecks.listings, true); assert.equal(input.networkRequests(), 0);
  return { rehearsalRunId: rehearsal.run.run.id, liveRunId: restored.id, pilotId: prepared.pilot.pilot.id, normalFixtureLiveRejected: true, trustedSavedLiveRestoration: true, listingOrigins: 2, protectedBuyerValues: [...new Set(protectedBuyerValues)] };
}
