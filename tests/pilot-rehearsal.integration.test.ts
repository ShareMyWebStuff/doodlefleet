import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { PilotRunDetail } from "../lib/pilot-runs/policy";
import { receiptPrivateSentinels } from "./helpers/etsy-receipt-fixtures";

register(new URL("./helpers/pilot-rehearsal-runtime-loader.mjs", import.meta.url));

test("PP045 rehearses two complete pilot journeys and four recoveries through authenticated production handlers", { timeout: 360_000 }, async (t) => {
  const { createPilotRehearsal, executePilotRehearsal } = await import("./helpers/pilot-rehearsal");
  const fixture = await createPilotRehearsal(); t.after(fixture.close);
  const result = await executePilotRehearsal(fixture), { http, actors: { workspace, foreignWorkspace, owner, operator, reviewer, stranger, admin }, pilot, database } = fixture;
  const route = "workspaces/[workspaceId]/launch-checklists/[pilotId]/runs", params = { pilotId: pilot.pilot.id, runId: result.run.run.id };

  await t.test("the refreshed source timeline retains exact revisions, actual costs and the buyer-approved release hash", async () => {
    const current = await http.call<PilotRunDetail>(route + "/[runId]", "GET", params);
    assert.equal(current.rehearsalCompleted, true); assert.equal(current.liveSignoffOutstanding, true); assert.equal(current.completions.length, 1);
    for (const journey of current.journeys) {
      assert.ok(journey.artworkId); assert.ok(journey.artworkVersionId); assert.ok(journey.approvedListingRevision); assert.ok(journey.stages.length >= 6); assert.ok(journey.stages.every((stage) => stage.status === "confirmed" && stage.reference && stage.at));
      let previousAt: number | null = null;
      for (const stage of journey.stages) { const at = stage.at ? Date.parse(String(stage.at)) : null; assert.equal(stage.elapsedMs, at !== null && previousAt !== null ? at - previousAt : null); if (at !== null) previousAt = at; }
    }
    const personalised = current.journeys.find((journey) => journey.kind === "personalised")!;
    assert.ok(personalised.stages.some((stage) => stage.checksum === result.finalHash));
    assert.equal(await database.prisma.buyerProofDecision.count({ where: { versionId: result.finalProofId, decision: "approved" } }), 1);
    const text = JSON.stringify(result.report); for (const sentinel of [...receiptPrivateSentinels, "Fixture Buyer", "1 Example Street", "SW1A 1AA", "Elodie", "\u00c9lodie", "psk_live_", "X-Amz-Signature", "fixture-receipt-access"]) assert.ok(!text.includes(sentinel), "Pilot telemetry excludes private buyer fields, provider credentials and private URLs.");
  });

  await t.test("fixture sources cannot become live evidence by selecting Live or changing a form field", async () => {
    const forged = await http.response(route + "/[runId]/complete", "POST", params, { fingerprint: result.run.fingerprint, confirmed: true, mode: "live", requestKey: randomUUID() }); assert.equal(forged.status, 400);
    const spend = await fixture.launch.approveSpend(owner, workspace.id, pilot.pilot.id, { route: "Fixture-only permitted pilot route", permissionReference: "Explicit local fixture authorisation; this does not permit a live order or charge.", amountMinor: 10000, currency: "GBP", note: "Owner authorises only the isolated rehearsal's spend record.", requestKey: randomUUID() });
    const spendEvidenceId = spend.evidence.find((entry) => entry.kind === "spend")!.id;
    let live = await http.call<PilotRunDetail>(route, "POST", { pilotId: pilot.pilot.id }, { mode: "live", spendEvidenceId, requestKey: randomUUID() });
    assert.equal(live.scenarioSourceRunId, result.run.run.id);
    assert.equal(live.observations.filter((item) => item.isCurrent && item.result === "passed").length, 4);
    const liveExercise = await http.response(route + "/[runId]/scenarios", "POST", { pilotId: pilot.pilot.id, runId: live.run.id }, { scenario: "paid_replay", orderId: result.standard.orderId, lineId: result.standard.lineId, ownerId: owner.id, nextAction: "Failure exercises belong to the fixture rehearsal.", requestKey: randomUUID() }); assert.equal(liveExercise.status, 400);
    for (const target of [result.standard, result.personalised]) live = await http.call<PilotRunDetail>(route + "/[runId]/journeys", "POST", { pilotId: pilot.pilot.id, runId: live.run.id }, { kind: target.kind, lineId: target.lineId, requestKey: randomUUID() });
    assert.equal(live.liveEvidenceReady, false); assert.equal(live.ready, false); assert.ok(live.blockers.length);
    const denied = await http.response(route + "/[runId]/complete", "POST", { pilotId: pilot.pilot.id, runId: live.run.id }, { fingerprint: live.fingerprint, confirmed: true, requestKey: randomUUID() }); assert.equal(denied.status, 409);
    const signoff = await http.response("workspaces/[workspaceId]/launch-checklists/[pilotId]/signoff", "POST", { pilotId: pilot.pilot.id }, { fingerprint: (await fixture.launch.get(owner, workspace.id, pilot.pilot.id)).readiness.fingerprint, confirmed: true, note: "Fixture evidence cannot grant live pilot sign-off.", requestKey: randomUUID() }); assert.equal(signoff.status, 409);
  });

  await t.test("the reader names a line's missing dispatch and unmatched actual cost instead of treating submission or estimates as completion", async () => {
    const missing = await fixture.queue(await fixture.newSale("standard")); await fixture.submit(missing);
    const current = await http.call<PilotRunDetail>(route, "POST", { pilotId: pilot.pilot.id }, { mode: "rehearsal", requestKey: randomUUID() });
    const scoped = { pilotId: pilot.pilot.id, runId: current.run.id };
    let linked = await http.call<PilotRunDetail>(route + "/[runId]/journeys", "POST", scoped, { kind: "standard", lineId: missing.lineId, requestKey: randomUUID() });
    const row = linked.journeys.find((journey) => journey.kind === "standard")!; assert.equal(row.ready, false); assert.ok(row.blockers.some((blocker) => /dispatch/iu.test(blocker.code + blocker.message))); assert.ok(row.blockers.some((blocker) => /cost/iu.test(blocker.code + blocker.message)));
    const unallocated = await fixture.transactions.record(owner, workspace.id, { shopId: fixture.pilot.pilot.shopId, source: "supplier_statement", reference: "PILOT-UNMATCHED-CHARGE-" + missing.receiptId, category: "supplier_charge", status: "confirmed", amountMinor: 1100, currency: "GBP", occurredAt: fixture.now().toISOString(), description: "Fixture actual statement awaiting exact allocation.", evidence: "The original statement has a stable reference but no verified order match.", confirmed: true, requestKey: randomUUID() }); assert.equal(unallocated.entry.unallocated, true);
    linked = await http.call<PilotRunDetail>(route + "/[runId]", "GET", scoped); assert.ok(linked.journeys.find((journey) => journey.kind === "standard")!.blockers.some((blocker) => /cost/iu.test(blocker.code + blocker.message)));
    const denied = await http.response(route + "/[runId]/complete", "POST", scoped, { fingerprint: linked.fingerprint, confirmed: true, requestKey: randomUUID() }); assert.equal(denied.status, 409);
    assert.ok(linked.blockers.every((blocker) => blocker.ownerId && blocker.nextAction && blocker.href));
  });

  await t.test("removing confirmed dispatch or unmatching an actual charge invalidates an already-completed rehearsal on the next request", async () => {
    // Deliberately corrupt only this disposable PostgreSQL cluster to represent
    // a missing restored source. Production writes retain their normal guards.
    // The explicit table names and scoped IDs cannot target the developer DB.
    const client = await database.pool.connect();
    const dispatch = await client.query("SELECT * FROM etsy_dispatch_intents WHERE workspace_id=$1 AND order_id=$2", [workspace.id, result.standard.orderId]);
    assert.equal(dispatch.rows.length, 1);
    async function corrupt(sql: string, values: unknown[]) {
      await client.query("BEGIN");
      try { await client.query("SET LOCAL session_replication_role = replica"); await client.query(sql, values); await client.query("COMMIT"); }
      catch (error) { await client.query("ROLLBACK"); throw error; }
    }
    try {
      await corrupt("DELETE FROM etsy_dispatch_intents WHERE workspace_id=$1 AND id=$2", [workspace.id, dispatch.rows[0].id]);
      let changed = await http.call<PilotRunDetail>(route + "/[runId]", "GET", params);
      assert.equal(changed.rehearsalCompleted, false); assert.ok(changed.journeys.find((journey) => journey.kind === "standard")!.blockers.some((blocker) => /dispatch/iu.test(blocker.code + blocker.message))); assert.equal(changed.completions.length, 1);
      await corrupt("INSERT INTO etsy_dispatch_intents SELECT * FROM json_populate_record(NULL::etsy_dispatch_intents, $1::json)", [JSON.stringify(dispatch.rows[0])]);
      const charge = await client.query("SELECT id,bound_order_id,bound_line_id,current_allocation FROM transaction_entries WHERE workspace_id=$1 AND bound_order_id=$2 AND category='supplier_production' AND status='confirmed'", [workspace.id, result.standard.orderId]); assert.equal(charge.rows.length, 1);
      try {
        await corrupt("UPDATE transaction_entries SET bound_order_id=NULL,bound_line_id=NULL,current_allocation=0 WHERE workspace_id=$1 AND id=$2", [workspace.id, charge.rows[0].id]);
        changed = await http.call<PilotRunDetail>(route + "/[runId]", "GET", params); assert.equal(changed.rehearsalCompleted, false); assert.ok(changed.journeys.find((journey) => journey.kind === "standard")!.blockers.some((blocker) => /cost_supplier_production/iu.test(blocker.code)));
        const stale = await http.response(route + "/[runId]/complete", "POST", params, { fingerprint: result.run.fingerprint, confirmed: true, requestKey: randomUUID() }); assert.equal(stale.status, 409);
      } finally { await corrupt("UPDATE transaction_entries SET bound_order_id=$3,bound_line_id=$4,current_allocation=$5 WHERE workspace_id=$1 AND id=$2", [workspace.id, charge.rows[0].id, charge.rows[0].bound_order_id, charge.rows[0].bound_line_id, charge.rows[0].current_allocation]); }
      assert.equal((await http.call<PilotRunDetail>(route + "/[runId]", "GET", params)).rehearsalCompleted, true);
    } finally {
      if (!(await client.query("SELECT id FROM etsy_dispatch_intents WHERE id=$1", [dispatch.rows[0].id])).rowCount) await corrupt("INSERT INTO etsy_dispatch_intents SELECT * FROM json_populate_record(NULL::etsy_dispatch_intents, $1::json)", [JSON.stringify(dispatch.rows[0])]);
      client.release();
    }
  });

  await t.test("normal authenticated guards deny direct foreign and ungranted access, including an already-open member session", async () => {
    for (const person of [null, operator, reviewer, stranger, admin]) { const response = await http.response(route + "/[runId]", "GET", params, undefined, person); assert.equal(response.status, person ? 403 : 401); }
    const foreign = await http.response(route + "/[runId]", "GET", { ...params, workspaceId: foreignWorkspace.id }, undefined, stranger); assert.equal(foreign.status, 404);
    const forged = await http.response(route + "/[runId]/journeys", "POST", { ...params, workspaceId: foreignWorkspace.id }, { kind: "standard", lineId: result.standard.lineId, requestKey: randomUUID() }, stranger); assert.equal(forged.status, 404);
    const [{ readyEtsyReceiptCatalogue, etsyReceiptConnectionFixture }, { createEtsyReceiptService }, { createEtsyReceiptWorker }] = await Promise.all([import("./helpers/etsy-receipt-fixtures"), import("../lib/etsy-receipts/service"), import("../lib/etsy-receipts/worker")]);
    const foreignCatalogue = await readyEtsyReceiptCatalogue({ database: database.prisma, actor: stranger, workspaceId: foreignWorkspace.id, store: fixture.store, now: fixture.now }, fixture.actors.foreignShop.id);
    const foreignConnection = await etsyReceiptConnectionFixture({ database: database.prisma, actor: stranger, workspaceId: foreignWorkspace.id, shopId: fixture.actors.foreignShop.id, now: fixture.now }, foreignCatalogue.connection);
    const configuration = { database: database.prisma, now: fixture.now, withSession: foreignConnection.withSession, checkConnection: foreignConnection.connection.assertReceiptReadAllowed, scheduleEnabled: false }, receipts = createEtsyReceiptService(configuration);
    await receipts.reconcile(stranger, foreignWorkspace.id, fixture.actors.foreignShop.id, { fullScan: true, requestKey: randomUUID() }); await createEtsyReceiptWorker(configuration).runOnce();
    const foreignLine = await database.prisma.etsyOrderTransaction.findFirstOrThrow({ where: { workspaceId: foreignWorkspace.id } });
    const ownRun = await http.call<PilotRunDetail>(route, "POST", { pilotId: pilot.pilot.id }, { mode: "rehearsal", requestKey: randomUUID() });
    const crossBinding = await http.response(route + "/[runId]/journeys", "POST", { pilotId: pilot.pilot.id, runId: ownRun.run.id }, { kind: "standard", lineId: foreignLine.id, requestKey: randomUUID() }); assert.equal(crossBinding.status, 404);
    await database.prisma.workspaceMembership.deleteMany({ where: { workspaceId: workspace.id, userId: reviewer.id } });
    assert.equal((await http.response(route + "/[runId]", "GET", params, undefined, reviewer)).status, 403);
    assert.equal(fixture.liveAttempts(), 0);
  });
});
