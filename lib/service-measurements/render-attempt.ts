import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { isBuyerProofRender } from "@/lib/buyer-proofs/render-settings";

type Render = { id: string; workspaceId: string; createdAt: Date; nextAttemptAt: Date; settings: Prisma.JsonValue };
async function available(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.render_attempt_measurements') IS NOT NULL present`;
  return rows[0]?.present === true;
}
async function context(tx: Prisma.TransactionClient, workspaceId: string) {
  await tx.$executeRaw`SELECT set_config('peppypress.measurement_workspace',${workspaceId},true),set_config('peppypress.measurement_worker','on',true)`;
}

/** Exact server-side worker boundaries only. No filename, settings, buyer
 * input, bytes, object key or exception text enters this table. Earlier
 * migration fixtures and private buyer-proof processing remain unchanged. */
export async function startRenderMeasurement(tx: Prisma.TransactionClient, row: Render, leaseId: string, at: Date) {
  if (isBuyerProofRender(row.settings) || !await available(tx)) return;
  await context(tx, row.workspaceId);
  const timestamps = await tx.$queryRaw<{ queuedAt: Date }[]>`
    SELECT GREATEST(${row.createdAt.toISOString()}::timestamptz,
      COALESCE((SELECT max(finished_at) FROM render_attempt_measurements WHERE render_id=${row.id}::uuid),${row.createdAt.toISOString()}::timestamptz),
      COALESCE((SELECT max(created_at) FROM render_retries WHERE render_id=${row.id}::uuid),${row.createdAt.toISOString()}::timestamptz)) AS "queuedAt"`;
  const queuedAt = timestamps[0]?.queuedAt ?? row.createdAt;
  // A server clock anomaly is unmeasured instead of inventing negative/zero
  // timing or preventing the underlying authorised render from proceeding.
  const eligibleAt = new Date(Math.max(queuedAt.getTime(), row.nextAttemptAt.getTime()));
  if (queuedAt > at || eligibleAt > at) return;
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO render_attempt_measurements
    (id,workspace_id,render_id,lease_id,queued_at,eligible_at,started_at,outcome)
    VALUES(${id}::uuid,${row.workspaceId},${row.id}::uuid,${leaseId}::uuid,${queuedAt.toISOString()}::timestamptz,${eligibleAt.toISOString()}::timestamptz,${at.toISOString()}::timestamptz,'running')
    ON CONFLICT(render_id,lease_id) DO NOTHING`;
}

export async function finishRenderMeasurement(tx: Prisma.TransactionClient, workspaceId: string, renderId: string, leaseId: string | null, outcome: "completed" | "failed" | "abandoned", at: Date) {
  if (!leaseId || !await available(tx)) return;
  await context(tx, workspaceId);
  await tx.$executeRaw`UPDATE render_attempt_measurements SET outcome=${outcome},finished_at=${at.toISOString()}::timestamptz
    WHERE workspace_id=${workspaceId} AND render_id=${renderId}::uuid AND lease_id=${leaseId}::uuid AND outcome='running' AND started_at<=${at.toISOString()}::timestamptz`;
}
