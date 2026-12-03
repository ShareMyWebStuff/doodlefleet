import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createTestDatabase } from "./database";
import { listingEditorActors } from "./listing-editor-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { getDatabase } from "../../lib/db";
import type { PilotRunDetail, PilotScenario } from "../../lib/pilot-runs/policy";
import type { SupplierOrderReview } from "../../lib/supplier-orders/policy";
import type { OrderReadinessDetail } from "../../lib/order-readiness/policy";
import { currentBuyerProof } from "./buyer-proof-fixtures";
import { preparePilotRehearsal, PILOT_REHEARSAL_URL } from "./pilot-rehearsal-fixtures";

/** Every cluster, credential, object and provider used here is disposable.
 * Never reads the developer's DATABASE_URL to choose the database. */
export async function createPilotRehearsal() {
  const database = await createTestDatabase(), names = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]])), originalFetch = globalThis.fetch, secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: PILOT_REHEARSAL_URL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  let closed = false, liveAttempts = 0;
  async function close() { if (closed) return; closed = true; globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } }
  try {
    const actors = await listingEditorActors(database, PILOT_REHEARSAL_URL, secret);
    globalThis.fetch = async () => { liveAttempts++; throw new Error("The PP045 rehearsal has no live provider transport."); };
    let instant = new Date("2026-12-03T12:00:00Z");
    const clock = { advance(milliseconds = 1001) { instant = new Date(instant.getTime() + milliseconds); } }, now = () => new Date(instant);
    const store = renderFixtureStorage(), fixture = await preparePilotRehearsal({ database: database.prisma, actor: actors.owner, workspaceId: actors.workspace.id, store, now }, actors.shopB.id, clock);
    return { ...fixture, actors, database, store, now, close, liveAttempts: () => liveAttempts };
  } catch (error) { await close(); throw error; }
}

export type PilotRehearsal = Awaited<ReturnType<typeof createPilotRehearsal>>;
const route = "workspaces/[workspaceId]/launch-checklists/[pilotId]/runs";

/** Shared by the integration test and the documented CLI. Assertions are made
 * against persisted workflow records, never user-supplied success labels. */
export async function executePilotRehearsal(fixture: PilotRehearsal) {
  const { http, pilot, database, actors: { owner, workspace }, retained, clock } = fixture;
  const params = { pilotId: pilot.pilot.id };
  let run = await http.call<PilotRunDetail>(route, "POST", params, { mode: "rehearsal", requestKey: randomUUID() });
  const scope = { ...params, runId: run.run.id };
  const get = () => http.call<PilotRunDetail>(route + "/[runId]", "GET", scope);
  async function observe(scenario: PilotScenario, orderId: string, lineId: string, priorVersionId?: string) {
    run = await http.call<PilotRunDetail>(route + "/[runId]/scenarios", "POST", scope, { scenario, orderId, lineId, ...(priorVersionId ? { priorVersionId } : {}), ownerId: owner.id, nextAction: "The fixture outcome is verified against its retained workflow records.", requestKey: randomUUID() });
    const saved = run.observations.find((item) => item.scenario === scenario); assert.ok(saved); assert.equal(saved.result, "passed", JSON.stringify(saved.observed)); return saved;
  }
  // The successful standard journey uses the ordinary non-personalised mapped
  // PP015 print. The nursery journey must obtain its own PP033 buyer decision.
  const standard = await fixture.queue(await fixture.newSale("standard"));
  const original = await fixture.newSale("personalised", "Elodie");
  let proof = await fixture.generate(original, null); const first = await fixture.share(original, proof);
  await fixture.decision(original, first, "approved", "The fixture buyer approved the first production design.");
  await http.call("workspaces/[workspaceId]/proofs/[lineId]/reopen", "POST", { lineId: original.lineId }, { expectedVersion: 1, reason: "The buyer corrected the nursery name after the first proof approval; obtain fresh consent before release.", requestKey: randomUUID() });
  const oldRelease = await http.response("workspaces/[workspaceId]/proofs/[lineId]/fulfilment", "GET", { lineId: original.lineId }); assert.ok([409, 410].includes(oldRelease.status));
  const buyer = await retained.readinessService.get(owner, workspace.id, original.orderId); assert.ok(buyer.buyer);
  await http.call("workspaces/[workspaceId]/orders/[orderId]/buyer", "POST", { orderId: original.orderId }, { expectedEvidenceId: buyer.buyer.id, addressAvailability: buyer.buyer.addressAvailability, address: buyer.buyer.address, gift: buyer.buyer.gift, personalisation: { [original.transactionId]: "\u00c9lodie" }, reference: "The fixture merchant records the buyer's corrected wording for the current version.", requestKey: randomUUID() });
  proof = await fixture.generate(original, 1); const second = await fixture.share(original, proof);
  const stale = await http.response("buyer-proofs/[lineId]/[versionId]/decision", "POST", { lineId: original.lineId, versionId: first.version.id }, { token: first.token, decision: "approved", comment: "Stale first-version tab", confirmed: true, requestKey: randomUUID() });
  assert.ok([409, 410].includes(stale.status));
  assert.equal((await retained.supplierOrders.review(owner, workspace.id, original.orderId)).eligible, false);
  await fixture.decision(original, second, "approved", "The corrected preview and exact production file are approved.");
  await fixture.decision(original, second, "approved", "The corrected preview and exact production file are approved.");
  const personalised = await fixture.queue(original), released = await fixture.assertProductionHash(original);
  assert.equal(released.versionId, second.version.id); assert.equal(released.sha256, currentBuyerProof(proof).production.checksum);
  for (const target of [standard, personalised]) {
    const repeated = await Promise.all([http.call<SupplierOrderReview>("workspaces/[workspaceId]/orders/[orderId]/supplier-submission/confirm", "POST", { orderId: target.orderId }, target.confirmation), http.call<SupplierOrderReview>("workspaces/[workspaceId]/orders/[orderId]/supplier-submission/confirm", "POST", { orderId: target.orderId }, target.confirmation)]);
    assert.ok(repeated.every((value) => value.intent?.id === target.intentId));
    await fixture.submit(target); await fixture.dispatch(target); await fixture.costs(target);
    run = await http.call<PilotRunDetail>(route + "/[runId]/journeys", "POST", scope, { kind: target.kind, lineId: target.lineId, requestKey: randomUUID() });
  }
  assert.equal(retained.transport.submissions.filter((item) => [standard.reference, personalised.reference].includes(item.external_order_number)).length, 2);
  const proofRecord = await database.prisma.buyerProofDecision.findUniqueOrThrow({ where: { versionId: second.version.id } });
  const pinned = await database.prisma.supplierSubmissionFile.findFirstOrThrow({ where: { workspaceId: workspace.id, intentId: personalised.intentId, lineId: personalised.lineId } });
  assert.equal(pinned.checksum, proofRecord.contentHash); assert.equal(pinned.checksum, released.sha256);
  await observe("proof_correction", original.orderId, original.lineId, first.version.id);

  // Replay the same paid receipt through overlapping normal refresh requests.
  const chargeCount = await database.prisma.transactionEntry.count({ where: { workspaceId: workspace.id, boundOrderId: standard.orderId, status: "confirmed" } });
  const submissions = retained.transport.submissions.length;
  await Promise.all([http.call("workspaces/[workspaceId]/orders/[orderId]/refresh", "POST", { orderId: standard.orderId }, { requestKey: randomUUID() }), http.call("workspaces/[workspaceId]/orders/[orderId]/refresh", "POST", { orderId: standard.orderId }, { requestKey: randomUUID() })]);
  await Promise.all([fixture.receiptWorker().runOnce(), fixture.receiptWorker().runOnce()]);
  await fixture.costs(standard); await retained.worker().runOnce();
  assert.equal(await database.prisma.etsyOrderReceipt.count({ where: { workspaceId: workspace.id, receiptId: standard.receiptId } }), 1);
  assert.equal(await database.prisma.etsyOrderTransaction.count({ where: { workspaceId: workspace.id, transactionId: standard.transactionId } }), 1);
  assert.equal(await database.prisma.transactionEntry.count({ where: { workspaceId: workspace.id, boundOrderId: standard.orderId, status: "confirmed" } }), chargeCount);
  assert.equal(retained.transport.submissions.length, submissions);
  await observe("paid_replay", standard.orderId, standard.lineId);

  // The provider accepts then loses its response. An inconclusive read is held;
  // restoring readback resumes the original reference without another create.
  const timeout = await fixture.queue(await fixture.newSale("standard"));
  retained.transport.hide(timeout.reference); retained.transport.loseNextCreateResponse();
  await retained.worker().runOnce();
  const uncertain = await retained.supplierOrders.review(owner, workspace.id, timeout.orderId); assert.equal(uncertain.intent!.status, "needs_reconciliation");
  retained.transport.reveal(timeout.reference);
  await http.call("workspaces/[workspaceId]/orders/[orderId]/supplier-submission/refresh", "POST", { orderId: timeout.orderId }, { requestKey: randomUUID() });
  await fixture.submit(timeout);
  assert.equal(retained.transport.submissions.filter((item) => item.external_order_number === timeout.reference).length, 1);
  await observe("supplier_timeout", timeout.orderId, timeout.lineId);

  // Queue an unsent physical line, cancel it through PP037, then let the real
  // worker recheck that hold. Another independent ready sale remains eligible.
  const cancellation = await fixture.queue(await fixture.newSale("standard"));
  const unaffected = await fixture.newSale("standard");
  await http.call("workspaces/[workspaceId]/orders/[orderId]/cancellations", "POST", { orderId: cancellation.orderId }, { scope: "lines", lines: [{ lineId: cancellation.lineId, quantity: 1 }], reason: "Fixture merchant cancellation arrived while this exact unsent pilot line was queued.", confirmed: true, requestKey: randomUUID() });
  await retained.worker().runOnce();
  assert.equal(retained.transport.submissions.filter((item) => item.external_order_number === cancellation.reference).length, 0);
  assert.equal((await retained.supplierOrders.review(owner, workspace.id, cancellation.orderId)).intent!.status, "held");
  const unaffectedReadiness = await http.call<OrderReadinessDetail>("workspaces/[workspaceId]/orders/[orderId]/readiness", "GET", { orderId: unaffected.orderId }); assert.equal(unaffectedReadiness.ready, true);
  await observe("queued_cancellation", cancellation.orderId, cancellation.lineId);

  run = await get();
  assert.ok(run.journeys.every((journey) => journey.ready), JSON.stringify(run.journeys.map((journey) => ({ kind: journey.kind, blockers: journey.blockers }))));
  assert.equal(run.ready, true, JSON.stringify(run.blockers));
  const body = { fingerprint: run.fingerprint, confirmed: true, requestKey: randomUUID() };
  const completed = await Promise.all([http.call<PilotRunDetail>(route + "/[runId]/complete", "POST", scope, body), http.call<PilotRunDetail>(route + "/[runId]/complete", "POST", scope, body)]);
  assert.equal(completed[0].completions.length, 1);
  run = await get(); assert.equal(run.rehearsalCompleted, true); assert.equal(run.liveSignoffOutstanding, true); assert.equal(run.liveEvidenceReady, false);
  assert.equal(run.observations.length, 4); assert.ok(run.observations.every((item) => item.isCurrent && item.result === "passed")); assert.equal(fixture.liveAttempts(), 0);
  clock.advance();
  return { run, standard, personalised, timeout, cancellation, unaffected, firstProofId: first.version.id, finalProofId: second.version.id, finalHash: released.sha256,
    report: { mode: "rehearsal", workspaceId: workspace.id, pilotId: pilot.pilot.id, runId: run.run.id, completed: run.rehearsalCompleted, liveSignoffOutstanding: run.liveSignoffOutstanding, authenticatedHandlerRequests: http.count(), liveProviderRequests: fixture.liveAttempts(), journeys: run.journeys.map((journey) => ({ kind: journey.kind, sku: journey.sku, receiptId: journey.receiptId, lineId: journey.lineId, stages: journey.stages.map((stage) => ({ key: stage.key, source: stage.source, reference: stage.reference, at: stage.at, elapsedMs: stage.elapsedMs, status: stage.status, checksum: stage.checksum, origin: stage.origin })) })), scenarios: run.observations.map((item) => ({ scenario: item.scenario, result: item.result, actor: item.actorName, at: item.createdAt, ownerId: item.ownerId, nextAction: item.nextAction, observed: item.observed })) } };
}
