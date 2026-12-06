import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import type { EtsySyncSnapshot } from "@/lib/etsy/sync-provider";
import { currentMaterialApproval, syncFieldValues, syncLink, type SyncJob } from "@/lib/etsy-sync/data";
import { syncDecisions, syncHash } from "@/lib/etsy-sync/policy";
import { assertScheduleIntegrity, scheduleEvent } from "./data";

export class ScheduledSyncGuardError extends Error {
  constructor(message: string, readonly kind: string) { super(message); this.name = "ScheduledSyncGuardError"; }
}

export async function scheduledUpdatesAvailable(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.scheduled_listing_updates') IS NOT NULL AS present`;
  return rows[0]?.present === true;
}

/** Called while holding the workspace lock, in the same transaction as the
 * child's write intent. Cancellation can succeed before this fence, or report
 * an operation already started; it can never confirm and then permit a write. */
export async function assertScheduledSyncWrite(
  tx: Prisma.TransactionClient,
  access: WorkspaceAccess,
  job: SyncJob,
  at: Date,
  remote?: EtsySyncSnapshot,
  mode: "write" | "resume" = "write",
) {
  if (!await scheduledUpdatesAvailable(tx)) return;
  const scheduled = await tx.scheduledListingUpdate.findUnique({ where: { id: job.requestKey } });
  if (!scheduled) return;
  try { assertScheduleIntegrity(scheduled); } catch { throw new ScheduledSyncGuardError("The saved schedule no longer matches its reviewed values. Review a new schedule before publishing.", "schedule_identity"); }
  const decisions = syncDecisions(scheduled.decisions);
  if (scheduled.workspaceId !== access.id || scheduled.workspaceId !== job.workspaceId || scheduled.listingId !== job.listingId || scheduled.shopId !== job.shopId || scheduled.requesterId !== job.requesterId || scheduled.requesterId !== access.ownerId || scheduled.syncJobId !== job.id || scheduled.reviewId !== job.reviewId || scheduled.reviewFingerprint !== job.fingerprint || syncHash([...decisions].sort((a, b) => a.fieldKey.localeCompare(b.fieldKey))) !== job.decisionHash || scheduled.approvalId !== job.approvalId || scheduled.approvalFingerprint !== job.approvalFingerprint) {
    throw new ScheduledSyncGuardError("This worker does not match the exact confirmed schedule and approved revision. Review a new schedule before publishing.", "schedule_identity");
  }
  if (scheduled.status === "uncertain" && mode === "resume") throw new ScheduledSyncGuardError("Check Etsy outcome before retrying this uncertain scheduled update. Reconciliation reads the saved listing without sending another update.", "outcome_unknown");
  if (!(mode === "resume" ? ["pending", "executing", "paused"] : ["pending", "executing"]).includes(scheduled.status) || !scheduled.confirmedAt || scheduled.cancelledAt) {
    throw new ScheduledSyncGuardError("This scheduled update is cancelled or paused. No outbound operation is allowed.", "schedule_paused");
  }
  if (scheduled.scheduledAt > at) throw new ScheduledSyncGuardError("The current scheduled time has not arrived. The previous execution time is no longer valid.", "schedule_not_due");
  const listing = await tx.listing.findFirst({ where: { id: job.listingId, workspaceId: access.id }, select: { titleVersion: true, updatedAt: true, editorState: { select: { version: true } } } });
  if (!listing || listing.titleVersion !== scheduled.titleVersion || (listing.editorState?.version ?? 0) !== scheduled.editorVersion || listing.updatedAt.getTime() !== scheduled.listingUpdatedAt.getTime()) {
    throw new ScheduledSyncGuardError("The listing changed after this schedule was reviewed. Its original revision remains attached; sign off the current listing and create a new schedule.", "revision_changed");
  }
  const link = await syncLink(tx, access.id, job.listingId), approval = await currentMaterialApproval(tx, access, link, at);
  if (!approval || approval.id !== scheduled.approvalId || approval.fingerprint !== scheduled.approvalFingerprint || approval.revision !== scheduled.approvalRevision) {
    throw new ScheduledSyncGuardError("The exact scheduled listing revision no longer has current owner sign-off. Review and approve the listing before creating a new schedule.", "approval_changed");
  }
  const unresolved = await tx.etsySyncJob.findFirst({ where: { workspaceId: access.id, listingId: job.listingId, id: { not: job.id }, items: { some: { status: "needs_attention", errorKind: "outcome_unknown", writeAttemptedAt: { not: null } } } }, select: { id: true } });
  if (unresolved) throw new ScheduledSyncGuardError("Another sync outcome or conflict needs review before this scheduled update can publish. Check Etsy outcome in Sync conflicts.", "sync_conflict");
  if (remote) {
    const fields = await syncFieldValues(tx, access, link, remote, at);
    if (fields.some((field) => field.classification === "conflict")) throw new ScheduledSyncGuardError("The current Etsy and DoodleFleet values contain an unresolved sync conflict. Resolve it before publishing the scheduled revision.", "sync_conflict");
  }
  if (mode === "resume") {
    await tx.scheduledListingUpdate.update({ where: { id: scheduled.id }, data: { status: scheduled.outboundStartedAt ? "executing" : "pending", lastError: null, errorKind: null, updatedAt: at } });
    await scheduleEvent(tx, scheduled, "retry_requested", "requested", at, { version: scheduled.version, syncJobId: job.id });
    return;
  }
  if (!scheduled.outboundStartedAt) {
    await tx.scheduledListingUpdate.update({ where: { id: scheduled.id }, data: { status: "executing", outboundStartedAt: at, actualAttemptAt: at, lastError: null, errorKind: null, updatedAt: at } });
    await scheduleEvent(tx, scheduled, "outbound_started", "requested", at, { version: scheduled.version, approvalId: scheduled.approvalId, scheduledAt: scheduled.scheduledAt.toISOString(), actualAttemptAt: at.toISOString() });
  }
}

/** Explicit retries retain the due time and original authority. An uncertain
 * write must first pass the existing read-only reconciliation operation. */
export async function resumeScheduledSync(tx: Prisma.TransactionClient, access: WorkspaceAccess, job: SyncJob, at: Date) {
  return assertScheduledSyncWrite(tx, access, job, at, undefined, "resume");
}
