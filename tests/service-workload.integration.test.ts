import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { WorkloadDetail } from "../lib/service-workload/policy";
import type { AssignedWorkList } from "../lib/assigned-client-work/policy";
import { createServiceWorkloadFixture, executeServiceWorkloadJourney } from "./helpers/service-workload-journey";
import { workloadRoute } from "./helpers/service-workload-http";
import { receiptPrivateSentinels } from "./helpers/etsy-receipt-fixtures";
import type { ServiceCoverWorkspace } from "../lib/service-workload/cover-policy";
import type { TaskRecord } from "../lib/workspaces/tasks";
import { prepareServiceWorkloadCoverFixture, serviceCoverRoute } from "./helpers/service-workload-cover";
import { setServicePlanRepresentative } from "../scripts/service-plan-access.mjs";

register(new URL("./helpers/service-workload-runtime-loader.mjs", import.meta.url));
test("PP057 service effort, internal labour and dated quality evidence preserve client billing and source authority", { timeout: 360_000 }, async t => {
  const fixture = await createServiceWorkloadFixture(); t.after(() => fixture.close());
  let journey!: Awaited<ReturnType<typeof executeServiceWorkloadJourney>>;
  await t.test("GBP100 agreed service revenue and two hours at GBP30 produce GBP60 internal cost and one recorded revision", async () => { journey = await executeServiceWorkloadJourney(fixture); });
  if (!journey) return;
  await t.test("stable work references and concurrent retries retain one effort aggregate, while stale edits preserve the current correction", async () => {
    await Promise.all([fixture.effort(fixture.revisions[0].id, "routine", 60), fixture.effort(fixture.revisions[0].id, "routine", 60)]);
    const operator = await fixture.state(fixture.operator); assert.equal(operator.effort.filter(row => row.operatorId === fixture.operator.id).length, 3);
    const current = operator.effort.find(row => row.id === journey.revisionEffort.id); assert.ok(current); assert.equal(current.current.minutes, 30); assert.equal(current.current.revisionCount, 1); assert.equal(current.history.length, 3);
    const stale = await fixture.http.response(workloadRoute + "/effort/[effortId]", "PUT", { expectedRevision: 1, workDate: "2026-12-03", minutes: 120, activity: "revision", revisionCount: 1, notes: "A stale open form must not overwrite the checked revision.", voided: false, requestKey: randomUUID() }, fixture.operator, { ...fixture.params, effortId: current.id }); assert.equal(stale.status, 409);
    const report = await fixture.report(); assert.equal(report.totalMinutes, 120); assert.equal(report.labourCostMinor, 6000); assert.equal(report.totalRevisionCount, 1); assert.deepEqual(await fixture.unchangedFinancials(), journey.baseline);
    fixture.tick(); const continued = await fixture.http.json<WorkloadDetail>(workloadRoute + "/effort/[effortId]", "PUT", { expectedRevision: current.currentRevision, workDate: "2026-12-03", minutes: 30, activity: "revision", revisionCount: 0, notes: "This entry now represents continuation of an already recorded revision.", voided: false, requestKey: randomUUID() }, fixture.operator, { ...fixture.params, effortId: current.id }), continuation = continued.effort.find(row => row.id === current.id); assert.ok(continuation);
    fixture.tick(); const omitted = await fixture.http.json<WorkloadDetail>(workloadRoute + "/effort/[effortId]", "PUT", { expectedRevision: continuation.currentRevision, workDate: "2026-12-03", minutes: 45, activity: "revision", notes: "Correct minutes without silently recording a new revision.", voided: false, requestKey: randomUUID() }, fixture.operator, { ...fixture.params, effortId: current.id }), omittedCount = omitted.effort.find(row => row.id === current.id); assert.ok(omittedCount); assert.equal(omittedCount.current.revisionCount, 0); assert.equal((await fixture.report()).totalRevisionCount, 0);
    fixture.tick(); await fixture.http.json<WorkloadDetail>(workloadRoute + "/effort/[effortId]", "PUT", { expectedRevision: omittedCount.currentRevision, workDate: "2026-12-03", minutes: 30, activity: "revision", revisionCount: 1, notes: "Final checked classification records the one delivered revision.", voided: false, requestKey: randomUUID() }, fixture.operator, { ...fixture.params, effortId: current.id }); assert.equal((await fixture.report()).totalRevisionCount, 1);
    assert.equal((await fixture.http.response(workloadRoute + "/rates", "POST", { operatorId: fixture.operator.id, hourlyMinor: 3100, currency: "GBP", effectiveFrom: "2026-12-01", reference: "CANNOT-REWRITE-PRIOR-RATE", requestKey: randomUUID() }, fixture.lead, fixture.params)).status, 409);
    await fixture.rate({ hourlyMinor: 6000, effectiveFrom: "2026-12-04", reference: "PP057-LATER-EFFECTIVE-GBP60" }); assert.equal((await fixture.report()).labourCostMinor, 6000);
  });
  await t.test("invalid minutes, revision counts and another merchant's work cannot enter this engagement", async () => {
    const body = { taskId: fixture.revisions[0].id, reference: "PP057-INVALID", workDate: "2026-12-03", minutes: 60, activity: "routine", revisionCount: 0, notes: "", requestKey: randomUUID() };
    for (const minutes of [0, 0.5, -1, 1441]) assert.equal((await fixture.http.response(workloadRoute + "/effort", "POST", { ...body, minutes, requestKey: randomUUID() }, fixture.operator, fixture.params)).status, 400);
    assert.equal((await fixture.http.response(workloadRoute + "/effort", "POST", { ...body, revisionCount: 1, requestKey: randomUUID() }, fixture.operator, fixture.params)).status, 400);
    assert.ok([403, 404].includes((await fixture.http.response(workloadRoute + "/effort", "POST", { ...body, taskId: fixture.foreignTask.id, requestKey: randomUUID() }, fixture.operator, fixture.params)).status));
  });
  await t.test("quality follows the exact dated procedure and its one follow-up appears in Assigned client work", async () => {
    const detail = await fixture.state(), quality = detail.quality.find(row => row.id === journey.quality.id); assert.ok(quality); assert.equal(quality.procedureVersion, 1); assert.equal(quality.procedureVersionId, journey.procedureVersion.id); assert.equal(detail.procedures.find(row => row.id === journey.procedure.id)?.currentVersion, 2); assert.ok(quality.followUp);
    const desk = await fixture.http.json<AssignedWorkList>("assigned-client-work", "GET", undefined, fixture.operator, {}, 200, { kind: "task", view: "mine", q: quality.followUp.action });
    assert.equal(desk.rows.filter(row => row.sourceId === quality.followUp!.taskId).length, 1); assert.ok(desk.rows.find(row => row.sourceId === quality.followUp!.taskId)?.workspaceId === fixture.workspaceId);
    const followUp = await fixture.tasks.get(fixture.operator, fixture.workspaceId, quality.followUp.taskId), reassigned = await fixture.tasks.update(fixture.owner, fixture.workspaceId, followUp.id, { version: followUp.version, assigneeId: fixture.owner.id });
    const retainedOwner = (await fixture.state()).quality.find(row => row.id === quality.id)?.followUp; assert.equal(retainedOwner?.ownerId, quality.followUp.ownerId); assert.equal(retainedOwner?.ownerName, quality.followUp.ownerName);
    await fixture.tasks.update(fixture.owner, fixture.workspaceId, reassigned.id, { version: reassigned.version, assigneeId: fixture.operator.id });
    assert.equal((await fixture.http.response(workloadRoute + "/quality", "POST", { ...journey.qualityBody, taskId: fixture.foreignTask.id, requestKey: randomUUID() }, fixture.lead, fixture.params)).status, 404);
    const foreign = await fixture.http.json<WorkloadDetail>(workloadRoute + "/procedures", "POST", { title: "Botanical-only private procedure", content: "This procedure belongs only to the second merchant.", changeSummary: "Initial second-merchant procedure.", requestKey: randomUUID() }, fixture.cover, { engagementId: fixture.foreign.id }), wrongVersion = foreign.procedures[0]?.versions[0]; assert.ok(wrongVersion);
    assert.equal((await fixture.http.response(workloadRoute + "/quality", "POST", { ...journey.qualityBody, procedureVersionId: wrongVersion.id, requestKey: randomUUID() }, fixture.lead, fixture.params)).status, 404);
    assert.equal((await fixture.http.response(workloadRoute + "/quality", "POST", { ...journey.qualityBody, followUpOwnerId: fixture.cover.id, requestKey: randomUUID() }, fixture.lead, fixture.params)).status, 400);
  });
  await t.test("ordinary operators and merchants cannot see internal rates or cost reports, and another workspace or Admin cannot acquire lead authority", async () => {
    for (const actor of [fixture.operator, fixture.owner]) {
      const detail = await fixture.state(actor); assert.deepEqual(detail.rates, []); assert.equal(detail.report, null);
      assert.equal((await fixture.http.response(workloadRoute + "/report", "GET", undefined, actor, fixture.params)).status, 403);
      assert.equal((await fixture.http.response(workloadRoute + "/rates", "POST", { operatorId: fixture.operator.id, hourlyMinor: 0, currency: "GBP", effectiveFrom: "2026-12-01", reference: "UNAUTHORISED-RATE", requestKey: randomUUID() }, actor, fixture.params)).status, 403);
    }
    assert.deepEqual((await fixture.state(fixture.owner)).effort, []);
    for (const actor of [fixture.stranger, fixture.admin, fixture.cover, null]) assert.ok([401, 403, 404].includes((await fixture.http.response(workloadRoute, "GET", undefined, actor, fixture.params)).status));
    const report = await fixture.report(); for (const value of [...receiptPrivateSentinels, "PRIVATE_SECOND_ADDRESS", "PRIVATE_CITY", "PRIVATE_POSTCODE", "buyer_email", "X-Amz-Signature"]) assert.ok(!JSON.stringify(report).includes(value));
  });
  await t.test("agreed revenue needs an explicit exact-period allocation and never adds the merchant invoice a second time", async () => {
    assert.equal((await fixture.report({ revenueBasis: "agreement" })).revenueMinor, null);
    const body = { agreementVersion: fixture.accepted.version, periodStart: "2026-12-01", periodEnd: "2026-12-31", amountMinor: 10000, currency: "GBP", reference: "PP057-EXPLICIT-DECEMBER-ALLOCATION", evidence: "The accepted GBP100 package explicitly applies to this full December service period. This internal report allocation creates no new invoice or recurring charge.", requestKey: randomUUID() };
    assert.equal((await fixture.http.response(workloadRoute + "/revenue", "POST", { ...body, amountMinor: 9900, requestKey: randomUUID() }, fixture.lead, fixture.params)).status, 409);
    await fixture.http.json<WorkloadDetail>(workloadRoute + "/revenue", "POST", body, fixture.lead, fixture.params); await fixture.http.json<WorkloadDetail>(workloadRoute + "/revenue", "POST", body, fixture.lead, fixture.params);
    const agreed = await fixture.report({ revenueBasis: "agreement" }); assert.equal(agreed.revenueMinor, 10000); assert.equal(agreed.revenueSources.length, 1); assert.equal(agreed.labourCostMinor, 6000); assert.equal(agreed.labourPercentage, 60); assert.equal((await fixture.report()).revenueMinor, 10000);
    assert.equal((await fixture.http.response(workloadRoute + "/revenue", "POST", { ...body, reference: "OVERLAPPING-SECOND-PACKAGE", periodStart: "2026-12-15", requestKey: randomUUID() }, fixture.lead, fixture.params)).status, 409); assert.deepEqual(await fixture.unchangedFinancials(), journey.baseline);
  });
  await t.test("missing rates and service revenue stay incomplete, while an evidenced zero rate is valid and no currency conversion is inferred", async () => {
    fixture.tick(); await fixture.effort(fixture.coverTask.id, "routine", 15, { reference: "PP057-LEAD-MISSING-RATE" }, fixture.lead);
    let report = await fixture.report(); assert.equal(report.totalMinutes, 135); assert.equal(report.labourCostMinor, null); assert.equal(report.complete, false); assert.ok(report.missing.some(row => /rate/iu.test(row.reason)));
    fixture.tick(); await fixture.rate({ operatorId: fixture.lead.id, hourlyMinor: 0, reference: "PP057-LEAD-EVIDENCED-ZERO" }); report = await fixture.report(); assert.equal(report.labourCostMinor, 6000); assert.equal(report.complete, true);
    const emptyPeriod = await fixture.report({ startDate: "2026-11-01", endDate: "2026-11-30" }); assert.equal(emptyPeriod.revenueMinor, null); assert.equal(emptyPeriod.complete, false);
    const usd = await fixture.report({ currency: "USD" }); assert.equal(usd.complete, false); assert.equal(usd.revenueMinor, null); assert.equal(usd.labourCostMinor, null);
    assert.deepEqual(await fixture.unchangedFinancials(), journey.baseline); assert.equal(fixture.providerCalls(), 0);
  });
  await t.test("timed cover grants only selected work, expires on the next stale-form request and preserves another merchant's independent grant", async () => {
    fixture.tick(); const covered = await prepareServiceWorkloadCoverFixture(fixture, journey.procedureVersion.id, { removeLeadMembershipBeforeCreate: true, endsAt: new Date(fixture.now().getTime() + 1_800_000).toISOString() }), taskParams = { workspaceId: fixture.workspaceId, id: fixture.coverTask.id };
    await fixture.http.json<ServiceCoverWorkspace>(serviceCoverRoute, "POST", covered.body, fixture.lead, covered.params);
    const active = await fixture.http.json<ServiceCoverWorkspace>(serviceCoverRoute, "GET", undefined, fixture.cover, covered.params, 200, { engagementId: fixture.main.id }); assert.equal(active.covers.filter(row => row.id === covered.cover.id).length, 1); assert.deepEqual(active.tasks.map(row => row.id), [fixture.coverTask.id]);
    const context = await fixture.state(fixture.cover); assert.equal(context.context.role, "cover"); assert.deepEqual(context.rates, []); assert.equal(context.report, null); assert.deepEqual(context.options.tasks.map(row => row.id), [fixture.coverTask.id]); assert.deepEqual(context.procedures.flatMap(row => row.versions.map(version => version.id)), [journey.procedureVersion.id]);
    const selected = await fixture.http.json<{ task: TaskRecord }>("workspaces/[workspaceId]/tasks/[id]", "GET", undefined, fixture.cover, taskParams); assert.equal(selected.task.listing, null); assert.ok(!JSON.stringify(selected).includes(fixture.listing.id)); assert.ok(!JSON.stringify(selected).includes(fixture.listing.title));
    for (const id of [fixture.excludedTask.id, journey.quality.followUp!.taskId]) assert.ok([403, 404].includes((await fixture.http.response("workspaces/[workspaceId]/tasks/[id]", "GET", undefined, fixture.cover, { ...taskParams, id })).status));
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/listings/[id]", "GET", undefined, fixture.cover, { workspaceId: fixture.workspaceId, id: fixture.listing.id })).status, 403);
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/listings/[id]", "GET", undefined, fixture.lead, { workspaceId: fixture.workspaceId, id: fixture.listing.id })).status, 403, "Narrow cover-lead authority does not restore permanent draft access.");
    for (const actor of [fixture.cover, fixture.lead]) assert.equal((await fixture.http.response("workspaces/[workspaceId]/activity", "GET", undefined, actor, { workspaceId: fixture.workspaceId })).status, 403, "Cover authority cannot expose general activity history.");
    for (const [route, body] of [[serviceCoverRoute, covered.body], [serviceCoverRoute + "/lead-grants", covered.grantBody]] as const) assert.equal((await fixture.http.response(route, "POST", { ...body, requestKey: randomUUID() }, fixture.cover, covered.params)).status, 403);
    assert.equal((await fixture.http.response(serviceCoverRoute, "POST", { ...covered.body, taskIds: [fixture.excludedTask.id], requestKey: randomUUID() }, fixture.lead, covered.params)).status, 403);
    assert.ok([400, 403].includes((await fixture.http.response(serviceCoverRoute, "POST", { ...covered.body, taskIds: [fixture.foreignTask.id], requestKey: randomUUID() }, fixture.owner, covered.params)).status));
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/tasks/[id]", "PATCH", { version: selected.task.version, assigneeId: fixture.cover.id }, fixture.cover, taskParams)).status, 403);
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/tasks", "POST", { checklistSourceId: "16.03", listingId: fixture.listing.id, title: "Cover cannot create extra work", expectedEvidence: "Not delegated", evidenceRequired: true, assigneeId: fixture.cover.id }, fixture.cover, { workspaceId: fixture.workspaceId })).status, 403);
    assert.equal((await fixture.http.response(workloadRoute + "/quality", "POST", { ...journey.qualityBody, requestKey: randomUUID() }, fixture.cover, fixture.params)).status, 403);
    assert.equal((await fixture.http.response(workloadRoute + "/procedures/[procedureId]", "PUT", { expectedVersion: 2, title: "Cover cannot replace the procedure", content: "Not delegated", changeSummary: "Not delegated", requestKey: randomUUID() }, fixture.cover, { ...fixture.params, procedureId: journey.procedure.id })).status, 403);
    const saved = await fixture.http.json<{ task: TaskRecord }>("workspaces/[workspaceId]/tasks/[id]", "PATCH", { version: selected.task.version, status: "in_progress", nextAction: "Confirm the exact master version using the selected procedure." }, fixture.cover, taskParams); assert.equal(saved.task.status, "in_progress");
    const desk = await fixture.http.json<AssignedWorkList>("assigned-client-work", "GET", undefined, fixture.cover, {}, 200, { kind: "task", view: "all" }); assert.ok(desk.rows.some(row => row.workspaceId === fixture.workspaceId && row.sourceId === fixture.coverTask.id)); assert.ok(!desk.rows.some(row => row.sourceId === fixture.excludedTask.id)); assert.ok(desk.rows.some(row => row.sourceId === fixture.foreignTask.id));
    assert.equal((await fixture.http.response("assigned-client-work/exports", "POST", { filters: { kind: "task", view: "all", page: 1 }, requestKey: randomUUID() }, fixture.cover)).status, 403, "Temporary cover does not authorise a combined export.");
    const download = await fixture.http.json<{ id: string }>("assigned-client-work/exports", "POST", { filters: { kind: "task", view: "all", merchant: fixture.foreign.workspaceId, page: 1 }, requestKey: randomUUID() }, fixture.cover);
    fixture.setTime(covered.endsAt);
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/tasks/[id]", "PATCH", { version: saved.task.version, status: "blocked", nextAction: "This stale cover form must be denied." }, fixture.cover, taskParams)).status, 403);
    assert.equal((await fixture.http.response(workloadRoute, "GET", undefined, fixture.cover, fixture.params)).status, 403); assert.equal((await fixture.http.response("assigned-client-work/exports/[exportId]/download", "GET", undefined, fixture.cover, { exportId: download.id })).status, 200, "An export scoped only to the independent normal grant remains authorised.");
    const refreshed = await fixture.http.json<AssignedWorkList>("assigned-client-work", "GET", undefined, fixture.cover, {}, 200, { kind: "task", view: "all" }); assert.ok(!refreshed.rows.some(row => row.workspaceId === fixture.workspaceId)); assert.ok(refreshed.rows.some(row => row.sourceId === fixture.foreignTask.id));
    assert.equal((await fixture.tasks.get(fixture.owner, fixture.workspaceId, fixture.coverTask.id)).status, "in_progress");
    const second = await fixture.http.json<{ task: TaskRecord }>("workspaces/[workspaceId]/tasks/[id]", "GET", undefined, fixture.cover, { workspaceId: fixture.foreign.workspaceId, id: fixture.foreignTask.id }); assert.equal(second.task.id, fixture.foreignTask.id);
    assert.equal((await fixture.http.json<ServiceCoverWorkspace>(serviceCoverRoute, "GET", undefined, fixture.owner, covered.params, 200, { engagementId: fixture.main.id })).covers.find(row => row.id === covered.cover.id)?.status, "expired");
    const replacement = await fixture.http.json<ServiceCoverWorkspace>(serviceCoverRoute, "POST", { ...covered.body, startsAt: fixture.now().toISOString(), endsAt: new Date(fixture.now().getTime() + 1_800_000).toISOString(), requestKey: randomUUID() }, fixture.lead, covered.params), activeAgain = replacement.covers.find(row => row.status === "active"); assert.ok(activeAgain);
    const revokeBody = { engagementId: fixture.main.id, coverId: activeAgain.id, requestKey: randomUUID() }; await fixture.http.json<ServiceCoverWorkspace>(serviceCoverRoute + "/revoke", "POST", revokeBody, fixture.lead, covered.params); await fixture.http.json<ServiceCoverWorkspace>(serviceCoverRoute + "/revoke", "POST", revokeBody, fixture.lead, covered.params); await fixture.http.json<ServiceCoverWorkspace>(serviceCoverRoute + "/revoke", "POST", { ...revokeBody, requestKey: randomUUID() }, fixture.owner, covered.params);
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/tasks/[id]", "GET", undefined, fixture.cover, taskParams)).status, 403);
    assert.equal(await fixture.database.prisma.workspaceCoverEvent.count({ where: { coverId: activeAgain.id, action: "cover_revoked" } }), 1);
    const activity = await fixture.database.prisma.governanceAudit.findMany({ where: { workspaceId: fixture.workspaceId, subjectType: { in: ["workspace_cover", "workspace_cover_lead_grant"] } } }); assert.ok(activity.some(row => row.subjectId === covered.cover.id && row.actorId === fixture.lead.id && row.outcome === "confirmed" && row.version)); assert.ok(activity.some(row => row.subjectId === activeAgain.id && row.actorId === fixture.lead.id && row.action === "cover_revoked"));
    const safeActivity = JSON.stringify(activity, (_, value) => typeof value === "bigint" ? value.toString() : value); for (const sentinel of receiptPrivateSentinels) assert.ok(!safeActivity.includes(sentinel));
    assert.deepEqual(await fixture.unchangedFinancials(), journey.baseline); assert.equal(fixture.providerCalls(), 0);
  });
  await t.test("revoking the exact PP008 lead assignment removes rate/report access without removing a separate merchant assignment", async () => {
    await setServicePlanRepresentative(fixture.database.prisma, { engagementId: fixture.main.id, userId: fixture.lead.id, email: fixture.lead.email, action: "revoke" });
    assert.equal((await fixture.http.response(workloadRoute, "GET", undefined, fixture.lead, fixture.params)).status, 403);
    assert.equal((await fixture.http.response(workloadRoute + "/report", "GET", undefined, fixture.lead, fixture.params)).status, 403);
    const independent = await fixture.state(fixture.lead, fixture.foreign.id); assert.equal(independent.context.role, "lead"); assert.equal(independent.permissions.canReport, true); assert.deepEqual(await fixture.unchangedFinancials(), journey.baseline);
  });
});
