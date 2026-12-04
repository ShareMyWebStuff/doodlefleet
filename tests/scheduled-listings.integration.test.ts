import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { scheduledListingJourneyFixture, executeScheduledListingJourney, iso } from "./helpers/scheduled-listings-journey";
import { scheduledListingRoute, scheduledUpdateRoute } from "./helpers/scheduled-listings-http";
import type { ScheduledUpdateDetail } from "../lib/scheduled-listings/policy";

register(new URL("./helpers/scheduled-listings-runtime-loader.mjs", import.meta.url));

test("PP048 schedules exact approved updates durably and rechecks every outbound operation", { timeout: 300_000 }, async (t) => {
  const fixture = await scheduledListingJourneyFixture(); t.after(fixture.close);
  let finished!: Awaited<ReturnType<typeof executeScheduledListingJourney>>;
  await t.test("09:00 London executes once at 09:07 and reschedule/cancel survive worker restart", async () => { finished = await executeScheduledListingJourney(fixture); });
  await t.test("concurrent confirmation converges on one immutable revision and one child job", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher duplicate confirmation"), preview = await fixture.preview(target.listingId);
    const [first, second] = await Promise.all([fixture.confirm(preview), fixture.confirm(preview)]);
    assert.equal(first.schedule.id, second.schedule.id); assert.equal(first.schedule.syncJobId, second.schedule.syncJobId); assert.ok(first.schedule.syncJobId);
    assert.equal(await fixture.database.prisma.etsySyncJob.count({ where: { workspaceId: fixture.workspace.id, requestKey: first.schedule.id } }), 1);
    fixture.setTime("2026-12-04T09:00:00Z"); const before = fixture.attempts.length; await fixture.worker().runOnce(); await fixture.worker().runOnce();
    assert.equal(fixture.attempts.length, before + 1); assert.equal((await fixture.get(first.schedule.id)).schedule.status, "completed");
  });
  await t.test("cancellation after pickup invalidates a delayed worker before its first write", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher picked up but cancelled"), pending = await fixture.schedule(target.listingId);
    fixture.setTime("2026-12-04T09:00:00Z"); const worker = fixture.worker(), claim = await worker.claim(); assert.ok(claim); assert.equal(claim.id, pending.schedule.syncJobId);
    const before = fixture.attempts.length, cancelled = await fixture.action(pending, "cancel"); assert.equal(cancelled.schedule.status, "cancelled");
    assert.equal((await worker.process(claim)).status, "lost"); await fixture.worker().runOnce(); assert.equal(fixture.attempts.length, before);
    assert.equal(fixture.sync.remote.snapshot(target.externalListingId).listing.title, target.initialTitle);
  });
  await t.test("rescheduling after pickup invalidates the old lease and stale form version", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher picked up then rescheduled"), pending = await fixture.schedule(target.listingId);
    fixture.setTime("2026-12-04T09:00:00Z"); const worker = fixture.worker(), claim = await worker.claim(); assert.ok(claim);
    const before = fixture.attempts.length, moved = await fixture.action(pending, "reschedule", { localTime: "11:00" });
    assert.equal((await worker.process(claim)).status, "lost"); assert.equal(fixture.attempts.length, before); assert.equal((await fixture.worker().runOnce()).claimed, 0);
    const stale = await fixture.http.response(scheduledUpdateRoute + "/[scheduleId]/cancel", "POST", { version: pending.schedule.version, requestKey: randomUUID(), confirmed: true }, fixture.owner, { scheduleId: pending.schedule.id }); assert.equal(stale.status, 409);
    await fixture.action(moved, "cancel");
  });
  await t.test("an exact reschedule retry after its due time returns the persisted result without another mutation", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher idempotent reschedule retry"), pending = await fixture.schedule(target.listingId);
    const requestKey = randomUUID(), values = { requestKey, localDate: "2026-12-04", localTime: "10:00", timeZone: "Europe/London" }, moved = await fixture.action(pending, "reschedule", values);
    fixture.setTime("2026-12-04T10:07:00Z"); const replayed = await fixture.action(pending, "reschedule", values);
    assert.equal(replayed.schedule.version, moved.schedule.version); assert.equal(iso(replayed.schedule.scheduledAt), iso(moved.schedule.scheduledAt));
    assert.equal(replayed.schedule.history.filter((event) => event.action === "listing_update_rescheduled").length, 1);
    await fixture.action(replayed, "cancel");
  });
  await t.test("an operation already past the outbound fence cannot be reported as cancelled", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher outbound operation already started"), pending = await fixture.schedule(target.listingId);
    let observed = false;
    fixture.beforePatch(async () => {
      const running = await fixture.get(pending.schedule.id); assert.equal(running.schedule.status, "executing"); assert.ok(running.schedule.outboundStartedAt); observed = true;
      const response = await fixture.http.response(scheduledUpdateRoute + "/[scheduleId]/cancel", "POST", { version: running.schedule.version, requestKey: randomUUID(), confirmed: true }, fixture.owner, { scheduleId: running.schedule.id });
      assert.equal(response.status, 409); assert.notEqual((await fixture.get(running.schedule.id)).schedule.status, "cancelled");
    });
    fixture.setTime("2026-12-04T09:00:00Z"); const before = fixture.attempts.length; await fixture.worker().runOnce(); assert.equal(observed, true); assert.equal(fixture.attempts.length, before + 1); assert.equal((await fixture.get(pending.schedule.id)).schedule.status, "completed");
  });
  await t.test("a title edit after scheduling pauses the exact old revision without publishing the newer title", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher approved pinned wording"), pending = await fixture.schedule(target.listingId), checked = await fixture.synchronizer.check(fixture.owner, fixture.workspace.id, target.listingId, { requestKey: randomUUID() }), title = checked.review!.fields.find((field) => field.field === "title")!;
    await fixture.synchronizer.saveLocal(fixture.owner, fixture.workspace.id, target.listingId, { reviewId: checked.review!.id, fingerprint: checked.review!.fingerprint, fieldKey: title.fieldKey, value: "Kingfisher newer unreviewed wording", requestKey: randomUUID() });
    fixture.setTime("2026-12-04T09:00:00Z"); const before = fixture.attempts.length; await fixture.worker().runOnce(); const paused = await fixture.get(pending.schedule.id);
    assert.equal(paused.schedule.status, "paused"); assert.match(paused.schedule.lastError ?? "", /revision|approv|local|changed/iu); assert.equal(fixture.attempts.length, before);
    assert.equal(paused.schedule.approvalId, pending.schedule.approvalId); assert.equal(fixture.sync.remote.snapshot(target.externalListingId).listing.title, target.initialTitle); assert.ok(paused.schedule.correctiveHref.includes(fixture.workspace.id));
  });
  await t.test("loss of the initiating seller authority pauses before a write even with an already-open schedule", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher actor authority revoked"), pending = await fixture.schedule(target.listingId), before = fixture.attempts.length;
    // Platform Admin is deliberately not seller-workspace authority. This
    // existing workflow permits only the owner to authorise Etsy updates.
    await fixture.database.prisma.user.update({ where: { id: fixture.owner.id }, data: { role: "admin" } });
    try { fixture.setTime("2026-12-04T09:00:00Z"); await fixture.worker().runOnce(); }
    finally { await fixture.database.prisma.user.update({ where: { id: fixture.owner.id }, data: { role: "seller" } }); }
    const paused = await fixture.get(pending.schedule.id); assert.equal(paused.schedule.status, "paused"); assert.match(paused.schedule.lastError ?? "", /permission|authorit|account|owner|access/iu); assert.equal(fixture.attempts.length, before);
  });
  await t.test("an expired or unusable connection pauses independently before any Etsy write", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher expired connection"), pending = await fixture.schedule(target.listingId), before = fixture.attempts.length;
    const original = await fixture.database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: fixture.shopA.id } });
    await fixture.database.prisma.etsyShopConnection.update({ where: { shopId: original.shopId }, data: { status: "reconnect_required", encryptedTokens: null, checkOutcome: "credential_unusable" } });
    try { fixture.setTime("2026-12-04T09:00:00Z"); await fixture.worker().runOnce(); }
    finally { await fixture.database.prisma.etsyShopConnection.update({ where: { shopId: original.shopId }, data: { status: original.status, encryptedTokens: original.encryptedTokens, checkOutcome: original.checkOutcome } }); }
    const paused = await fixture.get(pending.schedule.id); assert.equal(paused.schedule.status, "paused"); assert.match(paused.schedule.lastError ?? "", /connect|credential|Etsy/iu); assert.equal(fixture.attempts.length, before);
  });
  await t.test("a later unresolved remote conflict pauses with its own corrective action", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher pending remote conflict"), pending = await fixture.schedule(target.listingId), before = fixture.attempts.length;
    fixture.retained.connection.remote.records.get(target.externalListingId)!.listing.title = "Different Etsy wording after review";
    fixture.setTime("2026-12-04T09:00:00Z"); await fixture.worker().runOnce(); const paused = await fixture.get(pending.schedule.id);
    assert.equal(paused.schedule.status, "paused"); assert.match(paused.schedule.lastError ?? "", /Etsy|remote|review|conflict/iu); assert.equal(fixture.attempts.length, before); assert.ok(paused.schedule.correctiveHref.includes(fixture.workspace.id));
  });
  await t.test("a response-lost accepted update is confirmed by readback without a second write", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher accepted update response lost"), pending = await fixture.schedule(target.listingId), before = fixture.attempts.length;
    fixture.fail(target.externalListingId, true); fixture.setTime("2026-12-04T09:07:00Z"); await fixture.worker().runOnce();
    const uncertain = await fixture.get(pending.schedule.id); assert.equal(uncertain.schedule.status, "uncertain"); assert.equal(fixture.attempts.length, before + 1); assert.ok(uncertain.schedule.syncJobId);
    await assert.rejects(() => fixture.synchronizer.retry(fixture.owner, fixture.workspace.id, uncertain.schedule.syncJobId!, { requestKey: randomUUID() }), (error: unknown) => error instanceof Error && /outcome|reconcil|read/iu.test(error.message));
    assert.equal(fixture.attempts.length, before + 1);
    await fixture.worker().reconcile(fixture.owner, fixture.workspace.id, uncertain.schedule.syncJobId!);
    const confirmed = await fixture.get(pending.schedule.id); assert.equal(confirmed.schedule.status, "completed"); assert.equal(fixture.attempts.length, before + 1); assert.equal(fixture.sync.remote.snapshot(target.externalListingId).listing.title, target.title); assert.ok(confirmed.schedule.confirmedOutcomeAt); assert.equal(iso(confirmed.schedule.actualAttemptAt), "2026-12-04T09:07:00.000Z");
  });
  await t.test("an explicitly known failed write can retry the same due intent without repeating confirmed updates", async () => {
    fixture.setTime("2026-12-04T08:00:00Z"); const target = await fixture.target("Kingfisher known failed transport retry"), pending = await fixture.schedule(target.listingId), attempts = fixture.attempts.length, writes = fixture.sync.remote.writes.length;
    fixture.fail(target.externalListingId, false, "retryable"); fixture.setTime("2026-12-04T09:07:00Z"); await fixture.worker().runOnce();
    const failed = await fixture.get(pending.schedule.id); assert.equal(failed.schedule.status, "paused"); assert.equal(fixture.attempts.length, attempts + 1); assert.equal(fixture.sync.remote.writes.length, writes); assert.ok(failed.schedule.syncJobId);
    fixture.setTime("2026-12-04T09:08:00Z"); await fixture.synchronizer.retry(fixture.owner, fixture.workspace.id, failed.schedule.syncJobId!, { requestKey: randomUUID() }); await fixture.worker().runOnce();
    const completed = await fixture.get(pending.schedule.id); assert.equal(completed.schedule.status, "completed"); assert.equal(completed.schedule.syncJobId, pending.schedule.syncJobId); assert.equal(fixture.attempts.length, attempts + 2); assert.equal(fixture.sync.remote.writes.length, writes + 1); assert.equal(fixture.sync.remote.snapshot(target.externalListingId).listing.title, target.title);
    await fixture.worker().runOnce(); assert.equal(fixture.attempts.length, attempts + 2);
  });
  await t.test("private reads and writes reject other workspaces, platform Admin and non-authorised members", async () => {
    const data = finished.completed;
    for (const person of [fixture.stranger, fixture.admin, fixture.operator, fixture.reviewer]) {
      const read = await fixture.http.response(scheduledUpdateRoute + "/[scheduleId]", "GET", undefined, person, { scheduleId: data.schedule.id }); assert.equal(read.status, 403);
      const write = await fixture.http.response(scheduledListingRoute + "/preview", "POST", { localDate: "2026-12-04", localTime: "12:00", timeZone: "Europe/London", fields: ["title"], requestKey: randomUUID() }, person, { listingId: data.schedule.listingId }); assert.equal(write.status, 403);
    }
    const foreign = await fixture.http.response(scheduledUpdateRoute + "/[scheduleId]", "GET", undefined, fixture.stranger, { workspaceId: fixture.foreignWorkspace.id, scheduleId: data.schedule.id }); assert.equal(foreign.status, 404);
    const unauthenticated = await fixture.http.response(scheduledUpdateRoute, "GET", undefined, null); assert.equal(unauthenticated.status, 401);
    const wrongOrigin = await fixture.http.response(scheduledUpdateRoute + "/[scheduleId]/cancel", "POST", { version: data.schedule.version, requestKey: randomUUID(), confirmed: true }, fixture.owner, { scheduleId: data.schedule.id }, "https://foreign.example.test"); assert.equal(wrongOrigin.status, 403);
    const list = await fixture.http.call<{ schedules: ScheduledUpdateDetail["schedule"][] }>(scheduledUpdateRoute); assert.ok(list.schedules.some((row) => row.id === data.schedule.id)); assert.equal(fixture.networkRequests(), 0);
  });
});
