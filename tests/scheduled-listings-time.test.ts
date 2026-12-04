import assert from "node:assert/strict";
import test from "node:test";
import { resolveScheduledTime } from "../lib/scheduled-listings/policy";

test("PP048 named-zone scheduling resolves London winter and summer independently of the host zone", () => {
  const winter = resolveScheduledTime({ localDate: "2026-12-04", localTime: "09:00", timeZone: "Europe/London" });
  const summer = resolveScheduledTime({ localDate: "2027-07-04", localTime: "09:00", timeZone: "Europe/London" });
  assert.equal(winter.scheduledAt.toISOString(), "2026-12-04T09:00:00.000Z");
  assert.equal(summer.scheduledAt.toISOString(), "2027-07-04T08:00:00.000Z");
  assert.equal(winter.timeZone, "Europe/London"); assert.equal(winter.localDate, "2026-12-04"); assert.equal(winter.localTime, "09:00");
});

test("PP048 nonexistent spring clock-change time requires correction and cannot be coerced by a choice", () => {
  const value = { localDate: "2027-03-28", localTime: "01:30", timeZone: "Europe/London" };
  for (const disambiguation of [undefined, "earlier", "later"] as const) assert.throws(() => resolveScheduledTime({ ...value, disambiguation }), (error: unknown) => error instanceof Error && /does not exist|nonexistent|clock|skipped/iu.test(error.message));
});

test("PP048 autumn clock-change time requires an explicit occurrence and retains that selection", () => {
  const value = { localDate: "2027-10-31", localTime: "01:30", timeZone: "Europe/London" };
  assert.throws(() => resolveScheduledTime(value), (error: unknown) => error instanceof Error && /ambiguous|twice|occurrence|clock/iu.test(error.message));
  const earlier = resolveScheduledTime({ ...value, disambiguation: "earlier" }), later = resolveScheduledTime({ ...value, disambiguation: "later" });
  assert.equal(earlier.scheduledAt.toISOString(), "2027-10-31T00:30:00.000Z");
  assert.equal(later.scheduledAt.toISOString(), "2027-10-31T01:30:00.000Z");
  assert.equal(earlier.disambiguation, "earlier"); assert.equal(later.disambiguation, "later");
});

test("PP048 named-zone resolution supports a half-hour clock shift", () => {
  const value = { localDate: "2027-04-04", localTime: "01:45", timeZone: "Australia/Lord_Howe" };
  assert.throws(() => resolveScheduledTime(value));
  const earlier = resolveScheduledTime({ ...value, disambiguation: "earlier" }), later = resolveScheduledTime({ ...value, disambiguation: "later" });
  assert.equal(later.scheduledAt.getTime() - earlier.scheduledAt.getTime(), 30 * 60_000);
});

test("PP048 rejects invalid dates, wall times and unknown zones instead of applying host defaults", () => {
  for (const change of [{ localDate: "2027-02-29" }, { localDate: "2026-13-01" }, { localTime: "24:01" }, { localTime: "09:00Z" }, { timeZone: "Not/A_Time_Zone" }]) assert.throws(() => resolveScheduledTime({ localDate: "2026-12-04", localTime: "09:00", timeZone: "Europe/London", ...change }));
});
