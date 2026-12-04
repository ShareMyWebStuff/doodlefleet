import { resolveScheduledTime, ScheduleValidationError, type ScheduleLocalInput } from "@/lib/scheduled-listings/policy";

export type CalendarPlannedTime = ScheduleLocalInput;
export type CalendarTimeIssue = { field: string; message: string };

/** A partially entered wall clock is a draft, never a guessed execution time. */
export function normalizePlannedTime(input: CalendarPlannedTime) {
  if (!input.localDate || !input.localTime || !input.timeZone) return null;
  const resolved = resolveScheduledTime(input);
  return { ...resolved, instant: resolved.scheduledAt };
}

function offerInstant(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (!(value instanceof Date) && (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value))) return null;
  const at = new Date(value);
  if (!Number.isFinite(at.getTime())) return null;
  if (typeof value === "string" && at.toISOString().slice(0, 19) !== value.slice(0, 19)) return null;
  return at;
}

/** Offer limits are explicit instants and include both boundary instants. No
 * server-local midnight or unspecified time zone is substituted for missing data. */
export function validateOffer(validFrom: string | Date | null | undefined, validUntil: string | Date | null | undefined, plannedAt: Date | null): CalendarTimeIssue[] {
  const from = offerInstant(validFrom), until = offerInstant(validUntil), issues: CalendarTimeIssue[] = [];
  if (!from) issues.push({ field: "offer.validFrom", message: "Record the offer's valid-from time as an explicit UTC instant." });
  if (!until) issues.push({ field: "offer.validUntil", message: "Record the offer's valid-until time as an explicit UTC instant." });
  if (from && until && from > until) issues.push({ field: "offer.validUntil", message: "The offer must end on or after it begins." });
  if (!(plannedAt instanceof Date) || !Number.isFinite(plannedAt.getTime())) issues.push({ field: "planned", message: "Choose a complete publication date, time and named time zone before checking this dated offer." });
  else if (from && until && (plannedAt < from || plannedAt > until)) issues.push({ field: "planned", message: "The planned publication time falls outside this offer's validity period. Change the date or record the correct offer period." });
  return issues;
}

export { ScheduleValidationError };
