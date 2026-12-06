import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { createServiceMeasurementsService } from "../lib/service-measurements/service";
import { createTestDatabase } from "./helpers/database";
import { serviceMeasurementsFixtures } from "./helpers/service-measurements-fixtures";
import { operationalAlertFixtures } from "./helpers/operational-alerts-fixtures";

const denied = (error: unknown) => error instanceof Error && "status" in error && [400, 403, 404].includes(Number(error.status));
test("PP063 real worker boundaries, current states and private operational baselines remain scoped and durable", { timeout: 300_000 }, async (t) => {
  const database = await createTestDatabase(), oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Live providers are disabled for service measurement fixtures."); };
  t.after(async () => { globalThis.fetch = oldFetch; await database.close(); });
  const fixture = await serviceMeasurementsFixtures(database), { owner, operator, reviewer, stranger, workspace } = fixture;
  const service = () => createServiceMeasurementsService({ database: database.prisma, now: fixture.now });
  const completedJob = await fixture.queue(512);
  let firstLease = "", failedRender = "";
  await t.test("waiting and in-progress states survive new service instances without inventing durations", async () => {
    const waiting = await service().get(operator, workspace.id, { hours: 1 }); assert.equal(waiting.render.states.queued, 1); assert.equal(waiting.render.duration.samples, 0);
    fixture.advance(5000); const claim = await fixture.worker().claim(); assert.ok(claim); firstLease = claim.leaseId;
    const running = await service().get(operator, workspace.id, { hours: 1 }); assert.equal(running.render.states.running, 1); assert.equal(running.render.duration.samples, 0);
    assert.equal((await fixture.worker({ renderMs: 2000 }).process(claim)).status, "completed"); fixture.advance(1);
  });
  await t.test("completed output records the exact queue wait and verified render duration once", async () => {
    const result = await service().get(operator, workspace.id, { hours: 1 });
    assert.equal(result.render.states.completed, 1); assert.equal(result.render.queueWait.p95Ms, 5000); assert.equal(result.render.eligibleQueueWait.p95Ms, 5000); assert.equal(result.render.duration.p95Ms, 2000); assert.equal(result.render.attempts.errorRatePercent, 0);
    assert.equal((await database.prisma.renderAttemptMeasurement.findMany({ where: { workspaceId: workspace.id, leaseId: firstLease } })).length, 1);
    await assert.rejects(database.prisma.renderAttemptMeasurement.update({ where: { renderId_leaseId: { renderId: completedJob.items[0].id, leaseId: firstLease } }, data: { finishedAt: fixture.now() } }));
  });
  await t.test("failed output is unassigned despite requester attribution and keeps its first-observed age", async () => {
    const job = await fixture.queue(1024); failedRender = job.items[0].id; fixture.advance(3000);
    assert.equal((await fixture.worker({ renderMs: 1500, fail: true }).runOnce()).failed, 1); fixture.advance(1);
    const failed = await service().get(operator, workspace.id, { hours: 1 }); assert.equal(failed.render.states.failed, 1); assert.equal(failed.render.attempts.failed, 1); assert.equal(failed.render.attempts.errorRatePercent, 50);
    assert.equal(failed.unassignedFailures.count, 1); assert.equal(failed.unassignedFailures.oldest?.subjectId, failedRender); assert.equal(failed.unassignedFailures.oldest?.ageMs, 0);
    fixture.advance(60_000); const later = await service().get(operator, workspace.id, { hours: 1 }); assert.equal(later.unassignedFailures.oldest?.ageMs, 60_000);
    assert.equal((await fixture.renders.get(operator, workspace.id, job.job.id)).items[0].status, "failed");
    fixture.advance(10_000); await fixture.renders.retry(operator, workspace.id, job.job.id, failedRender); fixture.advance(4000);
    assert.equal((await fixture.worker({ renderMs: 1000 }).runOnce()).completed, 1); fixture.advance(1);
    const attempts = await database.prisma.renderAttemptMeasurement.findMany({ where: { renderId: failedRender }, orderBy: { startedAt: "asc" } });
    assert.equal(attempts.length, 2); assert.equal(attempts[1].startedAt.getTime() - attempts[1].queuedAt.getTime(), 4000, "A retry excludes earlier processing and operator delay from its own wait.");
    assert.equal((await service().get(operator, workspace.id, { hours: 1 })).unassignedFailures.count, 0);
  });
  await t.test("abandoned leases remain distinct and a late worker cannot rewrite a completed timing record", async () => {
    await fixture.queue(1600); const stopped = fixture.worker({ leaseMs: 10_000 }); const abandoned = await stopped.claim(); assert.ok(abandoned);
    fixture.advance(12_000); const replacement = fixture.worker({ renderMs: 1200, maxAttempts: 2, leaseMs: 10_000 }); const claimed = await replacement.claim(); assert.ok(claimed);
    assert.equal((await replacement.process(claimed)).status, "completed"); fixture.advance(1);
    assert.equal((await stopped.process(abandoned)).status, "lost");
    const result = await service().get(operator, workspace.id, { hours: 1 }); assert.equal(result.render.attempts.abandoned, 1); assert.equal(result.render.duration.samples, 4); assert.equal(result.render.attempts.errorRatePercent, 25);
    const old = await database.prisma.renderAttemptMeasurement.findUniqueOrThrow({ where: { renderId_leaseId: { renderId: abandoned.id, leaseId: abandoned.leaseId } } }); assert.equal(old.outcome, "abandoned"); assert.equal(old.finishedAt?.getTime(), old.startedAt.getTime() + 10_000);
  });
  await t.test("permissions, observation windows and privacy prevent metrics from widening workspace access", async () => {
    for (const person of [stranger, reviewer]) await assert.rejects(service().get(person, workspace.id), denied);
    await assert.rejects(service().get(operator, workspace.id, { hours: 0 }), denied);
    const result = await service().get(operator, workspace.id, { hours: 1 }); assert.equal(result.sync, null);
    const serialized = JSON.stringify(result);
    for (const forbidden of ["PRIVATE-BUYER-NAME", "X-Amz-Signature", "objectKey", "filename", "settings", "PNG", "lastError"]) assert.ok(!serialized.includes(forbidden), forbidden);
    fixture.advance(2 * 3_600_000); const outside = await service().get(operator, workspace.id, { hours: 1 }); assert.equal(outside.render.queueWait.samples, 0); assert.equal(outside.render.duration.samples, 0); assert.equal(outside.render.attempts.errorRatePercent, null); assert.equal(outside.render.states.completed, 3);
    await database.prisma.workspaceMembership.delete({ where: { workspaceId_userId: { workspaceId: workspace.id, userId: operator.id } } }); await assert.rejects(service().get(operator, workspace.id), denied);
    assert.equal((await service().get(owner, workspace.id)).access.role, "owner");
  });
  await t.test("merchant sync freshness uses confirmed reconciliation and actual sync-pass outcomes, not connection checks", async () => {
    const actual = await operationalAlertFixtures(database, "https://doodlefleet.example.test", randomBytes(48).toString("hex"));
    const measured = () => createServiceMeasurementsService({ database: database.prisma, now: actual.now }).get(actual.owner, actual.workspace.id, { hours: 1 });
    actual.advance(1000); const before = await measured(); assert.ok(before.sync?.lastSuccessfulAt, "The fixture published a confirmed Etsy listing.");
    const failed = await actual.unknownSync(); actual.advance(1); const pending = await measured(); assert.equal(pending.sync?.passes.failed, 1);
    await actual.recoverSync(failed.job.id); actual.advance(1); const recovered = await measured(); assert.equal(recovered.sync?.passes.completed, 1); assert.equal(recovered.sync?.errorRatePercent, 50); assert.equal(recovered.sync?.ageMs, 1);
    assert.equal((await createServiceMeasurementsService({ database: database.prisma, now: actual.now }).get(actual.operator, actual.workspace.id)).sync, null);
    const body = JSON.stringify(recovered);
    for (const forbidden of ["PRIVATE_BUYER_NAME", "Fixture Buyer", "1 Example Street", "Elodie", "psk_live_", "X-Amz-Signature", "Bearer "]) assert.ok(!body.includes(forbidden), forbidden);
  });
});
