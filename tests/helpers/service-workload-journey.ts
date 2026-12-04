import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { WorkloadDetail } from "../../lib/service-workload/policy";
import type { ServiceWorkloadFixture } from "./service-workload-fixtures";
import { workloadRoute } from "./service-workload-http";

export { createServiceWorkloadFixture } from "./service-workload-fixtures";
/** Browser seed stops before effort entry, so normal UI actions demonstrate
 * the report rather than rendering a precomputed result. */
export async function prepareServiceWorkloadFixture(fixture: ServiceWorkloadFixture) {
  await fixture.rate();
  const detail = await fixture.http.json<WorkloadDetail>(workloadRoute + "/procedures", "POST", { title: "Client handover and artwork version check", content: "Check the exact approved master version and client task. Record the next safe action without changing prices or granting publication authority.", changeSummary: "Initial client-specific handover procedure.", requestKey: randomUUID() }, fixture.lead, fixture.params);
  const procedure = detail.procedures.find(item => item.title === "Client handover and artwork version check"); assert.ok(procedure); const procedureVersion = procedure.versions.find(item => item.current); assert.ok(procedureVersion);
  return { procedure, procedureVersion, baseline: await fixture.unchangedFinancials(), tasks: { routine: fixture.revisions[0], revision: fixture.revisions[1], exception: fixture.revisions[2] } };
}

export async function executeServiceWorkloadJourney(fixture: ServiceWorkloadFixture) {
  const prepared = await prepareServiceWorkloadFixture(fixture);
  fixture.tick();
  await fixture.effort(prepared.tasks.routine.id, "routine", 60);
  fixture.tick();
  await fixture.effort(prepared.tasks.revision.id, "revision", 30);
  fixture.tick();
  let detail = await fixture.effort(prepared.tasks.exception.id, "exception", 30);
  const original = await fixture.report(); assert.equal(original.totalMinutes, 120); assert.equal(original.labourCostMinor, 6000); assert.equal(original.revenueMinor, 10000); assert.equal(original.labourPercentage, 60); assert.equal(original.complete, true); assert.equal(original.totalRevisionCount, 1);
  const revisionEffort = detail.effort.find(item => item.current.activity === "revision" && item.reference === "PP057-REVISION"); assert.ok(revisionEffort);
  fixture.tick();
  const edit = { expectedRevision: revisionEffort.currentRevision, workDate: revisionEffort.current.workDate, minutes: 45, activity: "revision", revisionCount: 1, notes: "Corrected measured effort; this still records one delivered revision, not another allowance consumption.", voided: false, requestKey: randomUUID() };
  detail = await fixture.http.json<WorkloadDetail>(workloadRoute + "/effort/[effortId]", "PUT", edit, fixture.operator, { ...fixture.params, effortId: revisionEffort.id });
  await fixture.http.json<WorkloadDetail>(workloadRoute + "/effort/[effortId]", "PUT", edit, fixture.operator, { ...fixture.params, effortId: revisionEffort.id });
  const corrected = detail.effort.find(item => item.id === revisionEffort.id); assert.ok(corrected); assert.equal(corrected.currentRevision, revisionEffort.currentRevision + 1);
  const revised = await fixture.report(); assert.equal(revised.totalMinutes, 135); assert.equal(revised.labourCostMinor, 6750); assert.equal(revised.totalRevisionCount, 1);
  const historical = await fixture.report({ cutoff: original.cutoff }); assert.equal(historical.totalMinutes, 120); assert.equal(historical.labourCostMinor, 6000); assert.equal(historical.totalRevisionCount, 1);
  fixture.tick();
  await fixture.http.json<WorkloadDetail>(workloadRoute + "/effort/[effortId]", "PUT", { ...edit, expectedRevision: corrected.currentRevision, minutes: 30, notes: "Final checked effort is thirty minutes; the same delivered revision remains recorded once.", requestKey: randomUUID() }, fixture.operator, { ...fixture.params, effortId: corrected.id });
  const final = await fixture.report(); assert.equal(final.totalMinutes, 120); assert.equal(final.labourCostMinor, 6000); assert.equal(final.labourPercentage, 60); assert.equal(final.totalRevisionCount, 1);
  fixture.tick();
  const qualityBody = { procedureVersionId: prepared.procedureVersion.id, taskId: fixture.coverTask.id, reviewedDate: "2026-12-03", outcome: "findings", findings: "The handover must name the exact master version before the next client action.", followUpOwnerId: fixture.operator.id, followUpDueDate: "2026-12-10", followUpAction: "Clarify the exact master version in the client handover.", requestKey: randomUUID() };
  const [quality] = await Promise.all([fixture.http.json<WorkloadDetail>(workloadRoute + "/quality", "POST", qualityBody, fixture.lead, fixture.params), fixture.http.json<WorkloadDetail>(workloadRoute + "/quality", "POST", qualityBody, fixture.lead, fixture.params)]);
  const review = quality.quality.find(item => item.procedureVersionId === prepared.procedureVersion.id && item.taskId === fixture.coverTask.id); assert.ok(review); assert.equal(review.procedureVersion, 1); assert.equal(review.reviewedDate, "2026-12-03"); assert.ok(review.reviewerName); assert.equal(review.followUp?.ownerId, fixture.operator.id); assert.equal(review.followUp?.dueDate, "2026-12-10"); assert.ok(review.followUp?.taskId);
  const current = await fixture.state(); assert.equal(current.quality.filter(item => item.id === review.id).length, 1);
  fixture.tick();
  const version2 = await fixture.http.json<WorkloadDetail>(workloadRoute + "/procedures/[procedureId]", "PUT", { expectedVersion: prepared.procedure.currentVersion, title: prepared.procedure.title, content: "Check and record the exact approved master version before recording the client handover. Keep all merchant decisions and external publication separate.", changeSummary: "Clarify the exact master-version check after the recorded quality finding.", requestKey: randomUUID() }, fixture.lead, { ...fixture.params, procedureId: prepared.procedure.id });
  const history = version2.procedures.find(item => item.id === prepared.procedure.id); assert.ok(history); assert.equal(history.currentVersion, 2); assert.equal(history.versions.find(item => item.number === 1)?.content, prepared.procedureVersion.content); assert.equal(version2.quality.find(item => item.id === review.id)?.procedureVersionId, prepared.procedureVersion.id);
  assert.deepEqual(await fixture.unchangedFinancials(), prepared.baseline); assert.equal(fixture.providerCalls(), 0);
  return { ...prepared, original, final, revisionEffort, quality: review, qualityBody, procedureVersion2: history.versions.find(item => item.number === 2)!, report: { mode: "fixture", currency: "GBP", agreedRevenueMinor: 10000, hourlyRateMinor: 3000, routineMinutes: 60, revisionMinutes: 30, exceptionMinutes: 30, totalMinutes: 120, internalLabourCostMinor: 6000, labourPercentage: 60, revisionCount: 1, editsAndRetriesCountedOnce: true, merchantInvoiceAndRetailEntriesUnchanged: true, qualityProcedureVersion: 1, currentProcedureVersion: 2, oneAssignedFollowUp: true, liveExternalRequests: fixture.providerCalls() } };
}
