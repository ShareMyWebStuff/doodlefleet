import type { WorkspaceAccess } from "@/lib/workspaces/access";
import type { EtsySyncField, EtsySyncValue } from "@/lib/etsy-sync/policy";

export type ScheduleLocalInput = { localDate: string; localTime: string; timeZone: string; disambiguation?: "earlier" | "later" };
export type ScheduledChange = { fieldKey: string; field: EtsySyncField; before: EtsySyncValue; after: EtsySyncValue };
export type ScheduledUpdateRecord = {
  id: string; workspaceId: string; listingId: string; listingTitle: string; shopId: string; shopName: string;
  status: string; version: number; approvalId: string; approvalRevision: number; fingerprint: string;
  changes: ScheduledChange[]; localDate: string; localTime: string; timeZone: string; disambiguation: string | null;
  scheduledAt: Date; actualAttemptAt: Date | null; outboundStartedAt: Date | null; confirmedOutcomeAt: Date | null;
  cancelledAt: Date | null; createdAt: Date; updatedAt: Date; requesterName: string; syncJobId: string | null;
  lastError: string | null; errorKind: string | null; correctiveHref: string;
  canConfirm: boolean; canCancel: boolean; canReschedule: boolean;
  history: { id: string; action: string; actorName: string; outcome: string; createdAt: Date; details: Record<string, unknown> }[];
};
export type ScheduledUpdateDetail = { access: WorkspaceAccess; schedule: ScheduledUpdateRecord };
export class ScheduleValidationError extends Error {
  constructor(readonly field: string, message: string, readonly status = 400, readonly candidates: string[] = []) { super(message); this.name = "ScheduleValidationError"; }
}

/** Resolve a wall clock without using the web server's local time zone. Enumerate
 * every minute offset used by IANA zones, then round-trip through Intl. This also
 * handles half-hour DST changes and quarter-hour standard offsets. */
export function resolveScheduledTime(input: ScheduleLocalInput) {
  if (typeof input.localDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(input.localDate)) throw new ScheduleValidationError("localDate", "Choose a date in YYYY-MM-DD format.");
  if (typeof input.localTime !== "string" || !/^\d{2}:\d{2}$/u.test(input.localTime)) throw new ScheduleValidationError("localTime", "Choose a local time in HH:mm format.");
  const [year, month, day] = input.localDate.split("-").map(Number), [hour, minute] = input.localTime.split(":").map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const valid = new Date(wall);
  if (year < 2000 || year > 2200 || month < 1 || month > 12 || day < 1 || valid.getUTCFullYear() !== year || valid.getUTCMonth() !== month - 1 || valid.getUTCDate() !== day || hour > 23 || minute > 59) throw new ScheduleValidationError("localDate", "Choose a valid calendar date and time between 2000 and 2200.");
  if (typeof input.timeZone !== "string" || input.timeZone.length > 80 || input.timeZone !== "UTC" && !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)+$/u.test(input.timeZone)) throw new ScheduleValidationError("timeZone", "Choose a named IANA time zone, such as Europe/London or Etc/UTC.");
  let format: Intl.DateTimeFormat;
  try { format = new Intl.DateTimeFormat("en-GB", { timeZone: input.timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); } catch { throw new ScheduleValidationError("timeZone", "Choose a supported named IANA time zone."); }
  const wanted = `${input.localDate}T${input.localTime}`, candidates: Date[] = [];
  // ±14 hours covers every current civil offset. Minute granularity is exact for
  // the supported contemporary scheduling range and avoids offset guessing.
  for (let offset = -14 * 60; offset <= 14 * 60; offset++) {
    const date = new Date(wall + offset * 60_000), parts = Object.fromEntries(format.formatToParts(date).map((part) => [part.type, part.value]));
    if (`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}` === wanted) candidates.push(date);
  }
  if (!candidates.length) throw new ScheduleValidationError("localTime", "This local time does not exist because the clocks move forward. Choose another time.");
  if (input.disambiguation !== undefined && !["earlier", "later"].includes(input.disambiguation)) throw new ScheduleValidationError("disambiguation", "Choose the earlier or later occurrence.");
  if (candidates.length > 1 && !input.disambiguation) throw new ScheduleValidationError("localTime", "This local time occurs twice because the clocks move back. Choose the earlier or later occurrence before saving.", 400, candidates.map((candidate) => candidate.toISOString()));
  return { localDate: input.localDate, localTime: input.localTime, timeZone: input.timeZone, disambiguation: candidates.length > 1 ? input.disambiguation! : null, scheduledAt: candidates[input.disambiguation === "later" ? candidates.length - 1 : 0] };
}
