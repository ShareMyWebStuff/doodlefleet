import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { createOperationalAlertService } from "@/lib/operational-alerts/service";
import { collectAlertSources } from "@/lib/operational-alerts/sources";
import { assertAlertSourceAccess } from "@/lib/operational-alerts/access";
import { assertWorkspacePermission, getWorkspaceAccess, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor, type WorkspaceAccess } from "@/lib/workspaces/access";
import { durationSummary, type ServiceMeasurements } from "./policy";

const failureSubjects = new Set(["render", "etsy_sync", "etsy_publish", "etsy_receipt", "readiness_hold", "supplier_submission", "supplier_payment", "etsy_dispatch"]);
type Attempt = { queuedAt: Date; eligibleAt: Date; startedAt: Date; finishedAt: Date | null; outcome: string };
function clock(value: Date) { const at = new Date(value); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "Use a valid service measurement clock."); return at; }

export function createServiceMeasurementsService(configuration: { database: PrismaClient; now?: () => Date }) {
  const { database } = configuration, now = () => clock(configuration.now?.() ?? new Date());
  async function unassigned(tx: Prisma.TransactionClient, actor: WorkspaceActor, access: WorkspaceAccess, at: Date): Promise<ServiceMeasurements["unassignedFailures"]> {
    const sources = await collectAlertSources(tx, access.id, at), eligible: { subjectType: string; subjectId: string; observedAt: Date; href: string }[] = [];
    for (const source of sources) {
      if (source.state !== "open" || !failureSubjects.has(source.subjectType)) continue;
      // Ordinary render access does not include private merchant operations.
      if (access.role !== "owner" && source.subjectType !== "render") continue;
      try { await assertAlertSourceAccess(tx, actor, access.id, source, at); }
      catch (error) { if (error instanceof WorkspaceAccessError && [403, 404, 409, 410].includes(error.status)) continue; throw error; }
      let assigneeId: string | null = null;
      if (source.subjectType === "readiness_hold") {
        const hold = await tx.orderReadinessHold.findFirst({ where: { id: source.subjectId, workspaceId: access.id }, select: { assigneeId: true, taskId: true } });
        if (hold?.taskId) {
          const task = await tx.workspaceTask.findFirst({ where: { id: hold.taskId, workspaceId: access.id, status: { not: "completed" } }, select: { assigneeId: true } });
          assigneeId = task?.assigneeId ?? null;
        } else assigneeId = hold?.assigneeId ?? null;
      }
      // Render/sync/submission/dispatch sources have requester attribution, not
      // a task assignee. Do not invent assignment from PP044's owner fallback.
      const active = assigneeId ? await tx.user.findFirst({ where: { id: assigneeId, emailVerified: true, banned: false, OR: [{ id: access.ownerId, role: "seller" }, { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "operator" } } }] }, select: { id: true } }) : null;
      if (active) continue;
      const occurrence = await tx.operationalAlert.findFirst({ where: { workspaceId: access.id, sourceKey: source.sourceKey, status: "open" }, orderBy: [{ openedAt: "asc" }, { id: "asc" }], select: { openedAt: true } });
      if (occurrence) eligible.push({ subjectType: source.subjectType, subjectId: source.subjectId, observedAt: occurrence.openedAt, href: source.href });
    }
    eligible.sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime() || a.subjectType.localeCompare(b.subjectType) || a.subjectId.localeCompare(b.subjectId));
    const first = eligible[0];
    return { count: eligible.length, oldest: first ? { ...first, ageMs: Math.max(0, at.getTime() - first.observedAt.getTime()) } : null, basis: "Open failure without an active explicitly assigned follow-up task. Requester attribution is not assignment. Age starts at the occurrence's first server observation, not an inferred failure time." };
  }
  return {
    async get(actor: WorkspaceActor, workspaceId: string, input: { hours?: unknown } = {}): Promise<ServiceMeasurements> {
      const hours = input.hours === undefined ? 24 : Number(input.hours);
      if (!Number.isSafeInteger(hours) || hours < 1 || hours > 720) throw new WorkspaceAccessError(400, "Choose a service observation window from 1 to 720 hours.");
      const initial = await getWorkspaceAccess(database, actor, workspaceId); assertWorkspacePermission(initial, "artwork:read");
      // Reuse the existing observation pipeline. It never retries source work
      // or sends a message; protected operations are authorised again below.
      await createOperationalAlertService({ database, now }).reconcile(workspaceId);
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (tx, access) => {
        const to = now(), from = new Date(to.getTime() - hours * 3_600_000);
        const states = { queued: 0, running: 0, completed: 0, failed: 0 };
        const counts = await tx.$queryRaw<{ status: string; count: number }[]>`SELECT status,count(*)::int count FROM artwork_renders WHERE workspace_id=${workspaceId} AND COALESCE(settings->>'kind','preview') NOT IN ('buyer-proof-production','buyer-proof-preview') GROUP BY status`;
        for (const row of counts) if (row.status in states) states[row.status as keyof typeof states] = row.count;
        const attempts = await tx.$queryRaw<Attempt[]>`SELECT queued_at "queuedAt",eligible_at "eligibleAt",started_at "startedAt",finished_at "finishedAt",outcome FROM render_attempt_measurements WHERE workspace_id=${workspaceId} AND started_at<${to.toISOString()}::timestamptz AND (started_at>=${from.toISOString()}::timestamptz OR finished_at>=${from.toISOString()}::timestamptz OR outcome='running')`;
        const started = attempts.filter((row) => row.startedAt >= from && row.startedAt < to);
        const settled = attempts.filter((row) => row.finishedAt && row.finishedAt >= from && row.finishedAt < to);
        const completed = settled.filter((row) => row.outcome === "completed").length, failed = settled.filter((row) => row.outcome === "failed").length, abandoned = settled.filter((row) => row.outcome === "abandoned").length;
        const legacy = await tx.$queryRaw<{ count: number }[]>`SELECT COALESCE(sum(GREATEST(r.attempt_count-(SELECT count(*) FROM render_attempt_measurements m WHERE m.render_id=r.id),0)),0)::int count FROM artwork_renders r WHERE r.workspace_id=${workspaceId} AND r.attempt_count>0 AND COALESCE(r.settings->>'kind','preview') NOT IN ('buyer-proof-production','buyer-proof-preview')`;
        let sync: ServiceMeasurements["sync"] = null;
        if (access.role === "owner") {
          const confirmed = await tx.$queryRaw<{ at: Date }[]>`SELECT confirmed_at at FROM etsy_sync_job_items WHERE workspace_id=${workspaceId} AND status='confirmed' AND baseline_advanced=true AND confirmed_at IS NOT NULL AND confirmed_at<=${to.toISOString()}::timestamptz
            UNION ALL SELECT verified_at at FROM etsy_publish_jobs WHERE workspace_id=${workspaceId} AND status='published' AND verified_at IS NOT NULL AND verified_at<=${to.toISOString()}::timestamptz
            UNION ALL SELECT last_successful_reconciliation at FROM etsy_receipt_cursors WHERE workspace_id=${workspaceId} AND last_successful_reconciliation IS NOT NULL AND last_successful_reconciliation<=${to.toISOString()}::timestamptz`;
          confirmed.sort((a, b) => b.at.getTime() - a.at.getTime());
          const passes = await tx.$queryRaw<{ status: string }[]>`SELECT details->>'status' status FROM etsy_sync_events WHERE workspace_id=${workspaceId} AND event='sync_pass_finished' AND created_at>=${from.toISOString()}::timestamptz AND created_at<${to.toISOString()}::timestamptz`;
          const ok = passes.filter((row) => row.status === "completed").length, bad = passes.filter((row) => ["partial", "failed", "needs_attention"].includes(row.status)).length;
          sync = { lastSuccessfulAt: confirmed[0]?.at ?? null, ageMs: confirmed[0] ? Math.max(0, to.getTime() - confirmed[0].at.getTime()) : null, confirmedSources: confirmed.length, passes: { completed: ok, failed: bad }, errorRatePercent: ok + bad ? bad / (ok + bad) * 100 : null };
        }
        return {
          access, observedAt: to, window: { from, to, hours },
          render: { states, queueWait: durationSummary(started.map((row) => row.startedAt.getTime() - row.queuedAt.getTime())), eligibleQueueWait: durationSummary(started.map((row) => row.startedAt.getTime() - row.eligibleAt.getTime())), duration: durationSummary(settled.filter((row) => row.outcome !== "abandoned").map((row) => row.finishedAt!.getTime() - row.startedAt.getTime())), attempts: { completed, failed, abandoned, running: attempts.filter((row) => row.outcome === "running").length, errorRatePercent: completed + failed ? failed / (completed + failed) * 100 : null }, legacyUnmeasured: legacy[0]?.count ?? 0 },
          sync, unassignedFailures: await unassigned(tx, actor, access, to),
          limitations: [
            "Window is UTC [from, to). Queue percentiles cover attempts started in the window; duration/error rates cover attempts finished in it. Current state counts are not restricted to the window.",
            "Queue wait includes retry backoff. Eligible queue wait excludes scheduled backoff. Render duration covers the worker's claim through verified storage readback, not just CPU image processing.",
            "Abandoned leases are recorded separately and excluded from render-duration and failed/(completed+failed) error-rate samples. Pre-migration or invalid-clock attempts remain unmeasured.",
            "Private buyer-proof renders are excluded. Merchant sync aggregates are Owner-only; their freshness is the latest confirmed listing field/publication/receipt reconciliation, not a connection health check or every shop's freshness.",
            "Sync error rate counts completed versus failed/partial/needs-attention sync passes in the window, including retries. No numeric target is configured for these operational baselines.",
          ],
        };
      });
    },
  };
}
