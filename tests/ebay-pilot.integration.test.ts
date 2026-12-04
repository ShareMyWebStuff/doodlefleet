import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { createJourneyFixture, runEbayPilotRehearsal, evaluate, rollout, type EbayPilotJourney } from "./helpers/ebay-pilot-journey";
import { ebayPilotRoute } from "./helpers/ebay-pilot-fixtures";
import { createTaskRepository } from "../lib/workspaces/tasks";
import { createHomeRepository } from "../lib/workspaces/home";
import type { AssignedWorkList } from "../lib/assigned-client-work/policy";
import { createEbayPilotWorker, EbayPilotWorkerCrash } from "../lib/ebay-pilot/worker";

register(new URL("./helpers/ebay-pilot-runtime-loader.mjs", import.meta.url));
test("PP058 scoped eBay rehearsal retains native orders, channel confirmation and reconciled actual money", { timeout: 360_000 }, async t => {
  const fixture = await createJourneyFixture(); t.after(() => fixture.close()); let journey!: EbayPilotJourney;
  let projectionCrashExercised = false;
  async function runWithCompetingWorkers(attemptId: string) {
    const row = await fixture.database.prisma.ebayPilotAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    if (row.kind === "paid_order" && !projectionCrashExercised) {
      projectionCrashExercised = true;
      const crashing = createEbayPilotWorker({ ...fixture.workerOptions, hooks: { afterOutcomeStored: async () => { throw new EbayPilotWorkerCrash(); } } });
      await assert.rejects(crashing.runOnce(), EbayPilotWorkerCrash);
      const retained = await fixture.database.prisma.ebayPilotAttempt.findUniqueOrThrow({ where: { id: attemptId } }); assert.equal(retained.status, "confirmed"); assert.equal(retained.failureCode, "local_reconciliation_pending"); assert.equal(await fixture.database.prisma.ebayPilotOrder.count(), 0); assert.equal(fixture.remote.executeCount("paid_order"), 1);
    }
    const restartedWorker = createEbayPilotWorker(fixture.workerOptions); await Promise.all([fixture.worker.runOnce(), restartedWorker.runOnce()]); return fixture.runAttempt(attemptId);
  }
  await t.test("required Type correction, competing workers, receipt-projection restart and actual supplier allocation complete only the rehearsal", async () => { journey = await runEbayPilotRehearsal(fixture, runWithCompetingWorkers, { onBlocked: async taskId => {
    await fixture.database.prisma.workspaceMembership.create({ data: { workspaceId: fixture.workspaceId, userId: fixture.coordinator.id, role: "operator" } });
    const tasks = createTaskRepository(fixture.database.prisma, { now: fixture.now }), selected = await tasks.get(fixture.operator, fixture.workspaceId, taskId); assert.equal(selected.status, "blocked"); await assert.rejects(tasks.complete(fixture.operator, fixture.workspaceId, taskId, { version: selected.version, evidence: "A generic task completion cannot reconcile the actual supplier charge." }), (error: unknown) => error instanceof Error && "status" in error && error.status === 403);
    await assert.rejects(tasks.get(fixture.coordinator, fixture.workspaceId, taskId)); assert.ok(!(await tasks.list(fixture.coordinator, fixture.workspaceId)).tasks.some(task => task.kind === "ebay_pilot"));
    const home = createHomeRepository(fixture.database.prisma, { now: fixture.now }); await home.setMilestone(fixture.owner, fixture.workspaceId, { taskId }); const hidden = await home.get(fixture.coordinator, fixture.workspaceId); assert.equal(hidden.counts.tasks, (await tasks.list(fixture.coordinator, fixture.workspaceId)).totalCount); assert.equal(hidden.milestone, null); assert.ok(!hidden.attention.some(item => item.id === taskId)); const responsible = await home.get(fixture.operator, fixture.workspaceId); assert.ok(responsible.attention.some(item => item.id === taskId)); assert.equal(responsible.milestone?.taskId, taskId); await home.setMilestone(fixture.owner, fixture.workspaceId, { taskId: null });
    const desk = await fixture.http.json<AssignedWorkList>("assigned-client-work", "GET", undefined, fixture.coordinator, {}, 200, { kind: "task", view: "open", q: selected.title }); assert.ok(!desk.rows.some(row => row.sourceId === taskId)); assert.equal(desk.filteredCount, 0);
    const exported = await fixture.http.json<{ id: string }>("assigned-client-work/exports", "POST", { filters: { kind: "task", view: "open", q: selected.title, page: 1 }, requestKey: randomUUID() }, fixture.coordinator); const csv = await fixture.http.response("assigned-client-work/exports/[exportId]/download", "GET", undefined, fixture.coordinator, { exportId: exported.id }); assert.equal(csv.status, 200); const text = await csv.text(); assert.ok(!text.includes(taskId)); assert.ok(!text.includes("Reconcile eBay"));
  } }); });
  if (!journey) return;
  await t.test("duplicate confirmations and financial-source replays have one listing, order/line, channel update and charge effect", async () => {
    const initial = { orders: await fixture.database.prisma.ebayPilotOrder.count(), lines: await fixture.database.prisma.ebayPilotLine.count(), shipments: await fixture.database.prisma.ebayPilotShipment.count(), entries: await fixture.database.prisma.transactionEntry.count(), executes: fixture.remote.executeCount() };
    await Promise.all([fixture.http.json(ebayPilotRoute + "/attempts", "POST", journey.paid.queued.body, fixture.operator, fixture.params), fixture.http.json(ebayPilotRoute + "/attempts", "POST", journey.paid.queued.body, fixture.operator, fixture.params)]);
    for (const attempt of [journey.paid, journey.dispatch, journey.cancellation, journey.secondPaid]) await fixture.http.json(ebayPilotRoute + "/attempts/[attemptId]/retry", "POST", { requestKey: randomUUID() }, fixture.operator, { ...fixture.params, attemptId: attempt.result.id });
    await Promise.all([journey.transactions.record(fixture.owner, fixture.workspaceId, { ...journey.chargeBody, requestKey: randomUUID() }), journey.transactions.record(fixture.owner, fixture.workspaceId, { ...journey.chargeBody, requestKey: randomUUID() })]);
    assert.deepEqual({ orders: await fixture.database.prisma.ebayPilotOrder.count(), lines: await fixture.database.prisma.ebayPilotLine.count(), shipments: await fixture.database.prisma.ebayPilotShipment.count(), entries: await fixture.database.prisma.transactionEntry.count(), executes: fixture.remote.executeCount() }, initial); assert.deepEqual([initial.orders, initial.lines, initial.shipments], [2, 2, 1]); assert.equal(await fixture.database.prisma.etsyOrderReceipt.count(), 0); assert.equal(await fixture.database.prisma.etsyOrderTransaction.count(), 0);
    assert.equal((await journey.transactions.order(fixture.owner, fixture.workspaceId, journey.shippedOrder.orderId)).contribution.currencies.find(row => row.currency === "GBP")?.confirmedMinor, 3000); assert.equal((await journey.transactions.order(fixture.owner, fixture.workspaceId, journey.cancelledOrder.orderId)).contribution.currencies.find(row => row.currency === "GBP")?.confirmedMinor, -200);
    assert.equal((await fixture.state()).orders.find(row => row.id === journey.cancelledOrder.id)?.cancellationStatus, "cancelled");
  });
  await t.test("assigned reconciliation remains source-controlled and resolved evidence survives refresh without acquiring live provenance", async () => {
    const tasks = createTaskRepository(fixture.database.prisma, { now: fixture.now }), task = await tasks.get(fixture.operator, fixture.workspaceId, journey.discrepancy.id); assert.equal(task.status, "completed");
    await evaluate(fixture); await evaluate(fixture); const complete = await rollout(fixture); assert.equal(complete.rehearsalComplete, true); assert.equal(complete.liveReady, false); assert.equal(complete.broaderRolloutAllowed, false); assert.ok(complete.scenarios.every(row => row.origin === "fixture"));
    assert.equal((await fixture.http.response(ebayPilotRoute + "/rollout/signoff", "POST", { fingerprint: complete.fingerprint, evidence: "A changed user label cannot turn this fixture rehearsal into a live pilot.", requestKey: randomUUID() }, fixture.owner, fixture.params)).status, 409);
    const before = fixture.remote.executeCount(); assert.equal((await fixture.http.response(ebayPilotRoute + "/attempts", "POST", { ...journey.listing.queued.body, origin: "live", requestKey: randomUUID() }, fixture.owner, fixture.params)).status, 400); assert.equal(fixture.remote.executeCount(), before);
  });
  await t.test("shop, approved-SKU and workspace boundaries hold on direct requests and private preview images", async () => {
    const before = fixture.remote.executeCount(); assert.ok([403, 404, 409].includes((await fixture.http.response(ebayPilotRoute + "/attempts", "POST", { ...journey.paid.queued.body, requestKey: randomUUID() }, fixture.owner, { workspaceId: fixture.workspaceId, shopId: fixture.secondShop.id })).status));
    assert.equal((await fixture.http.response(ebayPilotRoute, "PUT", { expectedRevision: 0, enabled: true, sellerAccountId: "fixture-other-shop-account", marketplaceId: "EBAY_GB", listingIds: [fixture.catalogue.draft.listing.id], variantIds: [fixture.catalogue.variant.id], responsibleId: fixture.operator.id, requestKey: randomUUID() }, fixture.owner, { workspaceId: fixture.workspaceId, shopId: fixture.secondShop.id })).status, 403);
    assert.equal((await fixture.http.response(ebayPilotRoute + "/authorisations", "POST", { ...journey.paid.permission.body, scope: { ...journey.paid.permission.body.scope, variantId: fixture.catalogue.excludedVariant.id }, requestKey: randomUUID() }, fixture.owner, fixture.params)).status, 403);
    assert.equal((await fixture.http.response(ebayPilotRoute + "/authorisations", "POST", { ...journey.paid.permission.body, spendLimitMinor: 3999, requestKey: randomUUID() }, fixture.owner, fixture.params)).status, 400);
    for (const actor of [fixture.stranger, fixture.admin, fixture.intake, fixture.coordinator, null]) { assert.ok([401, 403, 404].includes((await fixture.http.response(ebayPilotRoute, "GET", undefined, actor, fixture.params)).status)); assert.ok([401, 403, 404].includes((await fixture.http.response(ebayPilotRoute + "/previews/[previewId]/media/[itemId]", "GET", undefined, actor, { ...fixture.params, previewId: journey.preview.id, itemId: journey.preview.source.images[0].id })).status)); }
    const media = await fixture.http.response(ebayPilotRoute + "/previews/[previewId]/media/[itemId]", "GET", undefined, fixture.owner, { ...fixture.params, previewId: journey.preview.id, itemId: journey.preview.source.images[0].id }); assert.equal(media.status, 200); assert.match(media.headers.get("cache-control") ?? "", /no-store/u); assert.equal(fixture.remote.executeCount(), before); assert.equal(fixture.providerCalls(), 0);
  });
});

