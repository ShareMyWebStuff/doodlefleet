import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createScheduledListingService } from "../../lib/scheduled-listings/service";
import { createEtsySyncWorker } from "../../lib/etsy-sync/worker";
import type { ScheduledUpdateDetail } from "../../lib/scheduled-listings/policy";
import { createScheduledListingFixture } from "./scheduled-listings-fixtures";
import { scheduledListingHttp, scheduledListingRoute, scheduledUpdateRoute } from "./scheduled-listings-http";
import { setFixtureScheduledListingService } from "./scheduled-listings-runtime";

export async function scheduledListingJourneyFixture(baseURL?: string) {
  const fixture = await createScheduledListingFixture(baseURL), service = createScheduledListingService({ database: fixture.database.prisma, withSession: fixture.withSession, checkConnection: fixture.checkConnection, now: fixture.now });
  setFixtureScheduledListingService(service);
  const http = scheduledListingHttp(fixture.owner, fixture.workspace.id, fixture.baseURL);
  function worker() { return createEtsySyncWorker({ database: fixture.database.prisma, withSession: fixture.withSession, now: fixture.now, retryDelayMs: 0, leaseMs: 1000 }); }
  async function preview(listingId: string, values: Record<string, unknown> = {}) { return http.call<ScheduledUpdateDetail>(scheduledListingRoute + "/preview", "POST", { localDate: "2026-12-04", localTime: "09:00", timeZone: "Europe/London", fields: ["title"], requestKey: randomUUID(), ...values }, fixture.owner, { listingId }); }
  async function confirm(data: ScheduledUpdateDetail, values: Record<string, unknown> = {}) { return http.call<ScheduledUpdateDetail>(scheduledListingRoute + "/confirm", "POST", { previewId: data.schedule.id, fingerprint: data.schedule.fingerprint, requestKey: randomUUID(), confirmed: true, ...values }, fixture.owner, { listingId: data.schedule.listingId }); }
  async function schedule(listingId: string, values: Record<string, unknown> = {}) { return confirm(await preview(listingId, values)); }
  async function get(id: string) { return http.call<ScheduledUpdateDetail>(scheduledUpdateRoute + "/[scheduleId]", "GET", undefined, fixture.owner, { scheduleId: id }); }
  async function action(data: ScheduledUpdateDetail, name: "reschedule" | "cancel", values: Record<string, unknown> = {}) { return http.call<ScheduledUpdateDetail>(scheduledUpdateRoute + "/[scheduleId]/" + name, "POST", { version: data.schedule.version, requestKey: randomUUID(), ...(name === "cancel" ? { confirmed: true } : { localDate: "2026-12-04", localTime: "10:00", timeZone: "Europe/London" }), ...values }, fixture.owner, { scheduleId: data.schedule.id }); }
  return { ...fixture, service, http, worker, preview, confirm, schedule, get, action };
}
export type ScheduledJourneyFixture = Awaited<ReturnType<typeof scheduledListingJourneyFixture>>;
export function iso(value: Date | string | null) { return value === null ? null : new Date(value).toISOString(); }

/** Complete controlled-clock path through normal authenticated handlers. */
export async function executeScheduledListingJourney(fixture: ScheduledJourneyFixture) {
  const target = await fixture.target("Kingfisher scheduled title at nine"), preview = await fixture.preview(target.listingId);
  assert.equal(preview.schedule.status, "preview"); assert.equal(fixture.attempts.length, 0);
  const scheduled = await fixture.confirm(preview), initial = await fixture.get(scheduled.schedule.id);
  assert.equal(initial.schedule.status, "pending"); assert.equal(iso(initial.schedule.scheduledAt), "2026-12-04T09:00:00.000Z"); assert.equal(initial.schedule.timeZone, "Europe/London");
  fixture.setTime("2026-12-04T08:59:59Z"); assert.equal((await fixture.worker().runOnce()).claimed, 0); assert.equal(fixture.attempts.length, 0);
  fixture.setTime("2026-12-04T09:07:00Z"); await fixture.worker().runOnce();
  const completed = await fixture.get(initial.schedule.id); assert.equal(completed.schedule.status, "completed"); assert.equal(fixture.attempts.length, 1);
  assert.equal(iso(completed.schedule.actualAttemptAt), "2026-12-04T09:07:00.000Z"); assert.equal(iso(completed.schedule.confirmedOutcomeAt), "2026-12-04T09:07:00.000Z");
  assert.equal(fixture.sync.remote.snapshot(target.externalListingId).listing.title, target.title);
  await fixture.worker().runOnce(); assert.equal(fixture.attempts.length, 1);
  fixture.setTime("2026-12-04T08:00:00Z");
  const second = await fixture.target("Kingfisher rescheduled and cancelled"), pending = await fixture.schedule(second.listingId), moved = await fixture.action(pending, "reschedule");
  assert.equal(iso(moved.schedule.scheduledAt), "2026-12-04T10:00:00.000Z"); assert.ok(moved.schedule.version > pending.schedule.version);
  fixture.setTime("2026-12-04T09:00:00Z"); await fixture.worker().runOnce(); assert.equal(fixture.attempts.length, 1);
  const cancelled = await fixture.action(moved, "cancel"); assert.equal(cancelled.schedule.status, "cancelled");
  fixture.setTime("2026-12-04T10:07:00Z"); await fixture.worker().runOnce(); assert.equal(fixture.attempts.length, 1);
  assert.equal((await fixture.get(cancelled.schedule.id)).schedule.status, "cancelled"); assert.equal(fixture.networkRequests(), 0);
  return { scheduled: initial, completed, cancelled, report: { provider: "fixture", clock: "controlled", scheduledAt: iso(initial.schedule.scheduledAt), zone: initial.schedule.timeZone, actualAttemptAt: iso(completed.schedule.actualAttemptAt), confirmedOutcomeAt: iso(completed.schedule.confirmedOutcomeAt), earlyWrites: 0, confirmedWrites: 1, repeatedWorkerWrites: 0, rescheduledOldTimeWrites: 0, cancelledRestartWrites: 0, liveNetworkRequests: fixture.networkRequests() } };
}
