import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { syncHash, syncUuid } from "@/lib/etsy-sync/policy";
import { syncJson } from "@/lib/etsy-sync/data";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { ScheduleValidationError, type ScheduledChange, type ScheduledUpdateRecord } from "./policy";

export const scheduledInclude = { events: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] } };
export type StoredSchedule = Prisma.ScheduledListingUpdateGetPayload<{ include: typeof scheduledInclude }>;
export type ScheduleFingerprintInput = Pick<StoredSchedule, "workspaceId" | "listingId" | "shopId" | "requesterId" | "approvalId" | "approvalRevision" | "approvalFingerprint" | "titleVersion" | "editorVersion" | "listingUpdatedAt" | "reviewId" | "reviewFingerprint" | "scheduledAt" | "localDate" | "localTime" | "timeZone" | "disambiguation"> & { decisions: unknown; changes: unknown };
export function scheduleFingerprint(row: ScheduleFingerprintInput) {
  return syncHash({ workspaceId: row.workspaceId, listingId: row.listingId, shopId: row.shopId, requesterId: row.requesterId, approvalId: row.approvalId, approvalRevision: row.approvalRevision, approvalFingerprint: row.approvalFingerprint, titleVersion: row.titleVersion, editorVersion: row.editorVersion, listingUpdatedAt: row.listingUpdatedAt.toISOString(), reviewId: row.reviewId, reviewFingerprint: row.reviewFingerprint, decisions: row.decisions, changes: row.changes, scheduledAt: row.scheduledAt.toISOString(), localDate: row.localDate, localTime: row.localTime, timeZone: row.timeZone, disambiguation: row.disambiguation });
}
export function assertScheduleIntegrity(row: ScheduleFingerprintInput & { fingerprint: string }) {
  if (scheduleFingerprint(row) !== row.fingerprint) throw new ScheduleValidationError("fingerprint", "This schedule no longer matches its reviewed values. Open a new schedule preview.", 409);
}
export async function findSchedule(tx: Prisma.TransactionClient, workspaceId: string, id: string): Promise<StoredSchedule> {
  const row = await tx.scheduledListingUpdate.findFirst({ where: { id: syncUuid(id, "scheduleId"), workspaceId }, include: scheduledInclude });
  if (!row) throw new WorkspaceAccessError(404, "Scheduled update not found in this workspace.");
  assertScheduleIntegrity(row);
  return row;
}
export function scheduleRecord(row: StoredSchedule): ScheduledUpdateRecord {
  const pending = ["pending", "paused"].includes(row.status) && !row.outboundStartedAt;
  let correctiveHref = `/workspaces/${row.workspaceId}/listings/${row.listingId}/publication`;
  if (row.errorKind === "connection") correctiveHref = `/workspaces/${row.workspaceId}/shops/${row.shopId}/connections`;
  else if (row.errorKind === "permission") correctiveHref = `/workspaces/${row.workspaceId}/people`;
  else if (["conflict", "sync_conflict", "remote_changed", "stale_review", "unavailable", "retryable", "outcome_unknown"].includes(row.errorKind ?? "") || row.status === "uncertain") correctiveHref = row.syncJobId ? `/workspaces/${row.workspaceId}/sync-jobs/${row.syncJobId}` : `/workspaces/${row.workspaceId}/listings/${row.listingId}/etsy`;
  return { id: row.id, workspaceId: row.workspaceId, listingId: row.listingId, listingTitle: row.listingTitle, shopId: row.shopId, shopName: row.shopName, status: row.status, version: row.version, approvalId: row.approvalId, approvalRevision: row.approvalRevision, fingerprint: row.fingerprint, changes: row.changes as unknown as ScheduledChange[], localDate: row.localDate, localTime: row.localTime, timeZone: row.timeZone, disambiguation: row.disambiguation, scheduledAt: row.scheduledAt, actualAttemptAt: row.actualAttemptAt, outboundStartedAt: row.outboundStartedAt, confirmedOutcomeAt: row.confirmedOutcomeAt, cancelledAt: row.cancelledAt, createdAt: row.createdAt, updatedAt: row.updatedAt, requesterName: row.requesterName, syncJobId: row.syncJobId, lastError: row.lastError, errorKind: row.errorKind, correctiveHref, canConfirm: row.status === "preview", canCancel: pending, canReschedule: pending, history: row.events.map((event) => ({ id: event.id, action: event.action, actorName: event.actorName, outcome: event.outcome, createdAt: event.createdAt, details: event.details as Record<string, unknown> })) };
}
/** Identity was verified when the intent was stored. Background outcomes retain
 * that initiating identity even when the permission check is what just failed. */
export async function scheduleEvent(tx: Prisma.TransactionClient, row: { id: string; workspaceId: string; requesterId: string; requesterName: string }, action: string, outcome: string, at: Date, details: Record<string, unknown> = {}, requestKey?: string, actor?: { id: string; name: string }) {
  return tx.scheduledListingEvent.create({ data: { workspaceId: row.workspaceId, scheduleId: row.id, actorId: actor?.id ?? row.requesterId, actorName: actor?.name ?? row.requesterName, action, outcome, createdAt: at, details: syncJson(details), requestKey } });
}
