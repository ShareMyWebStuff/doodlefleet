import "server-only";

import { createHash } from "node:crypto";
import type { PersonalisationField } from "@/lib/personalisation/text";
import { artworkFields, artworkInteger, artworkText, artworkUuid } from "@/lib/artwork/policy";
import { canonicalMockupJson } from "@/lib/mockups/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export const personalisationFields = artworkFields;
export const personalisationUuid = artworkUuid;
export const personalisationText = artworkText;
export type PersonalisationPolicy = { buyerApprovalRequired: boolean; revisionAllowance: number; reminderHours: number; reminderReference: "proof_sent" };
export type PersonalisationPrint = { approvalId: string; preparationId: string; revision: number; artworkId: string; versionId: string; width: number; height: number; checksum: string; title: string };
export type PersonalisationSnapshot = { field: PersonalisationField; policy: PersonalisationPolicy; font: { id: string; name: string; sha256: string; license: string }; print: PersonalisationPrint; preview: { id: string; sha256: string; width: number; height: number; rendererVersion: string; metrics: unknown }; previous: { revision: number; field: PersonalisationField; policy: PersonalisationPolicy } | null };
export function personalisationHash(value: unknown) { return createHash("sha256").update(canonicalMockupJson(JSON.parse(JSON.stringify(value)))).digest("hex"); }
export function personalisationRevision(value: unknown) { return artworkInteger(value, "personalisation revision", 2_147_483_647, 1); }
export function normalizePersonalisationPolicy(value: unknown): PersonalisationPolicy {
  const input = personalisationFields(value, ["buyerApprovalRequired", "revisionAllowance", "reminderHours", "reminderReference"]);
  if (typeof input.buyerApprovalRequired !== "boolean" || input.reminderReference !== "proof_sent") throw new WorkspaceAccessError(400, "Record whether buyer approval is required and measure reminders from proof sent.");
  return { buyerApprovalRequired: input.buyerApprovalRequired, revisionAllowance: artworkInteger(input.revisionAllowance, "included revision allowance", 20, 0), reminderHours: artworkInteger(input.reminderHours, "reminder hours after proof sent", 720, 1), reminderReference: "proof_sent" };
}
export function defaultPersonalisationPolicy(): PersonalisationPolicy { return { buyerApprovalRequired: true, revisionAllowance: 1, reminderHours: 48, reminderReference: "proof_sent" }; }
export function personalisationTime(value: unknown, label: string): Date {
  if (typeof value !== "string") throw new WorkspaceAccessError(400, `${label} must be an ISO timestamp with an explicit timezone.`);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/u.exec(value);
  if (!match || Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6]) > 59) throw new WorkspaceAccessError(400, `${label} must include a valid date, time and timezone, with at most millisecond precision.`);
  const day = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`); const at = new Date(value);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== `${match[1]}-${match[2]}-${match[3]}` || !Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, `${label} must contain a real calendar date and timezone.`);
  return at;
}
