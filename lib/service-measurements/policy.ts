import type { WorkspaceAccess } from "@/lib/workspaces/access";

export type DurationSummary = { samples: number; p50Ms: number | null; p95Ms: number | null; maxMs: number | null };
/** Measurement windows are UTC with millisecond precision, independent of the
 * merchant's display timezone and its daylight-saving transitions. */
export function formatMeasurementTime(value: Date | string) {
  const dateTime = new Date(value).toISOString();
  return { dateTime, label: dateTime.replace("T", " ").replace("Z", " UTC") };
}
export type ServiceMeasurements = {
  access: WorkspaceAccess;
  observedAt: Date;
  window: { from: Date; to: Date; hours: number };
  render: {
    states: { queued: number; running: number; completed: number; failed: number };
    queueWait: DurationSummary;
    eligibleQueueWait: DurationSummary;
    duration: DurationSummary;
    attempts: { completed: number; failed: number; abandoned: number; running: number; errorRatePercent: number | null };
    legacyUnmeasured: number;
  };
  sync: null | { lastSuccessfulAt: Date | null; ageMs: number | null; confirmedSources: number; passes: { completed: number; failed: number }; errorRatePercent: number | null };
  unassignedFailures: { count: number; oldest: null | { subjectType: string; subjectId: string; observedAt: Date; ageMs: number; href: string }; basis: string };
  limitations: string[];
};

/** Nearest-rank percentiles. No sample means unavailable, never a zero. */
export function durationSummary(values: number[]): DurationSummary {
  const sorted = values.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  if (!sorted.length) return { samples: 0, p50Ms: null, p95Ms: null, maxMs: null };
  return { samples: sorted.length, p50Ms: sorted[Math.ceil(sorted.length * 0.5) - 1], p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1], maxMs: sorted[sorted.length - 1] };
}
