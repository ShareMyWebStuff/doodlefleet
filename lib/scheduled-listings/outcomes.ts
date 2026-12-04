import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { SyncJob } from "@/lib/etsy-sync/data";
import { scheduledUpdatesAvailable } from "./gate";
import { scheduleEvent } from "./data";

/** Persist parent outcomes even when the initiating actor has lost access.
 * This runs under the worker's workspace lock and only projects its own saved
 * child result; it grants no read or write authority to that former actor. */
export async function recordScheduledSyncOutcome(tx: Prisma.TransactionClient, job: SyncJob, at: Date) {
  if (!await scheduledUpdatesAvailable(tx)) return;
  const row = await tx.scheduledListingUpdate.findUnique({ where: { id: job.requestKey } });
  if (!row || row.workspaceId !== job.workspaceId || row.syncJobId !== job.id || ["cancelled", "completed"].includes(row.status)) return;
  if (["queued", "running"].includes(job.status)) return;
  const uncertain = job.items.some((item) => item.writeAttemptedAt && item.errorKind === "outcome_unknown"), completed = job.status === "completed";
  const failed = job.items.find((item) => !["confirmed", "local_saved"].includes(item.status));
  const status = completed ? "completed" : uncertain ? "uncertain" : "paused";
  const errorKind = completed ? null : uncertain ? "outcome_unknown" : failed?.errorKind ?? "attempt_limit";
  const lastError = completed ? null : uncertain ? "Etsy's outcome needs checking. Read back the saved listing before considering another write." : failed?.lastError ?? "The bounded worker attempt limit was reached. Review the saved result before retrying.";
  const confirmedOutcomeAt = completed ? new Date(Math.max(...job.items.map((item) => item.confirmedAt?.getTime() ?? at.getTime()))) : null;
  await tx.scheduledListingUpdate.update({ where: { id: row.id }, data: { status, errorKind, lastError, confirmedOutcomeAt, updatedAt: at } });
  if (row.status !== status || row.errorKind !== errorKind || row.confirmedOutcomeAt?.getTime() !== confirmedOutcomeAt?.getTime()) {
    await scheduleEvent(tx, row, completed ? "etsy_outcome_confirmed" : uncertain ? "etsy_outcome_unknown" : "execution_paused", completed ? "confirmed" : uncertain ? "unknown" : "held", at, { version: row.version, syncJobId: job.id, kind: errorKind, confirmedOutcomeAt: confirmedOutcomeAt?.toISOString() ?? null });
  }
}
