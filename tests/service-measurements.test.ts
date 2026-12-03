import assert from "node:assert/strict";
import test from "node:test";
import { durationSummary, formatMeasurementTime } from "../lib/service-measurements/policy";

test("PP063 timing summaries use nearest-rank percentiles and distinguish absent data from known zero", () => {
  assert.deepEqual(durationSummary([]), { samples: 0, p50Ms: null, p95Ms: null, maxMs: null });
  assert.deepEqual(durationSummary([0]), { samples: 1, p50Ms: 0, p95Ms: 0, maxMs: 0 });
  assert.deepEqual(durationSummary([100, 500, 300, 200, 400]), { samples: 5, p50Ms: 300, p95Ms: 500, maxMs: 500 });
  assert.deepEqual(durationSummary([Number.NaN, -1, 100]), { samples: 1, p50Ms: 100, p95Ms: 100, maxMs: 100 });
});

test("PP063 measurement windows retain UTC seconds and milliseconds during British Summer Time", () => {
  assert.deepEqual(formatMeasurementTime("2026-07-01T12:34:56.789Z"), { dateTime: "2026-07-01T12:34:56.789Z", label: "2026-07-01 12:34:56.789 UTC" });
});

test("PP063 distinct instants remain distinct across the autumn repeated local hour", () => {
  assert.equal(formatMeasurementTime(new Date("2026-10-25T00:30:00.001Z")).label, "2026-10-25 00:30:00.001 UTC");
  assert.equal(formatMeasurementTime(new Date("2026-10-25T01:30:00.001Z")).label, "2026-10-25 01:30:00.001 UTC");
});
