import "server-only";

import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { WorkspaceAccessError, type WorkspaceActor, type WorkspaceAccess, type WorkspaceCoverScope } from "@/lib/workspaces/access";
import { coverStoredIds } from "./cover-policy";

type CoverReader = Partial<Pick<Prisma.TransactionClient, "$queryRaw">>;
type ActiveCover = { id: string; taskIds: unknown; procedureVersionIds: unknown; startsAt: Date; endsAt: Date; leadGrantId: string | null; leadExpiresAt: Date | null; leadTaskIds: unknown; leadProcedureVersionIds: unknown };
export async function serviceCoverTablesAvailable(database: CoverReader) {
  return Boolean(database.$queryRaw && (await database.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.workspace_covers') IS NOT NULL AS available`)[0]?.available);
}
export async function activeServiceCoverWorkspaceIds(database: CoverReader, userId: string, at: Date): Promise<string[]> {
  if (!await serviceCoverTablesAvailable(database)) return [];
  return (await database.$queryRaw!<{ workspaceId: string }[]>`SELECT DISTINCT workspace_id AS "workspaceId" FROM workspace_covers WHERE operator_id=${userId} AND revoked_at IS NULL AND starts_at<=${at.toISOString()}::timestamptz AND ends_at>${at.toISOString()}::timestamptz ORDER BY workspace_id`).map(row => row.workspaceId);
}
/** Cover is never a membership. Only explicitly opted-in task/procedure
 * resolvers call this fallback, and its original delegation is rechecked. */
export async function activeServiceCover(database: CoverReader, userId: string, workspaceId: string, at: Date): Promise<WorkspaceCoverScope | null> {
  if (!Number.isFinite(at.getTime()) || !await serviceCoverTablesAvailable(database)) return null;
  const rows = await database.$queryRaw!<ActiveCover[]>`
    SELECT c.id,c.task_ids AS "taskIds",c.procedure_version_ids AS "procedureVersionIds",c.starts_at AS "startsAt",c.ends_at AS "endsAt",
      c.lead_grant_id AS "leadGrantId",g.expires_at AS "leadExpiresAt",g.task_ids AS "leadTaskIds",g.procedure_version_ids AS "leadProcedureVersionIds"
    FROM workspace_covers c
    JOIN workspaces w ON w.id=c.workspace_id
    JOIN "user" merchant ON merchant.id=w.owner_id AND merchant.role='seller' AND merchant."emailVerified"=true AND COALESCE(merchant.banned,false)=false
    JOIN service_engagements e ON e.id=c.engagement_id AND e.workspace_id=c.workspace_id AND e.merchant_user_id=w.owner_id
    JOIN service_invitations invitation ON invitation.engagement_id=e.id AND invitation.accepted_at IS NOT NULL AND invitation.accepted_by_id=w.owner_id
    LEFT JOIN workspace_cover_lead_grants g ON g.id=c.lead_grant_id AND g.workspace_id=c.workspace_id AND g.engagement_id=c.engagement_id
    LEFT JOIN service_representative_grants representative ON representative.engagement_id=c.engagement_id
    LEFT JOIN "user" lead ON lead.id=g.user_id
    WHERE c.workspace_id=${workspaceId} AND c.operator_id=${userId} AND c.revoked_at IS NULL AND c.starts_at<=${at.toISOString()}::timestamptz AND c.ends_at>${at.toISOString()}::timestamptz
      AND NOT EXISTS(SELECT 1 FROM workspace_memberships membership WHERE membership.workspace_id=c.workspace_id AND membership.user_id=c.operator_id AND membership.role='reviewer')
      AND (c.lead_grant_id IS NULL OR (g.revoked_at IS NULL AND g.expires_at>${at.toISOString()}::timestamptz AND g.granted_by_id=w.owner_id
        AND representative.active=true AND representative.user_id=g.user_id AND representative.revoked_at IS NULL
        AND lead."emailVerified"=true AND COALESCE(lead.banned,false)=false AND lead.role IN ('seller','admin')))
    ORDER BY c.id`;
  const valid = rows.filter(row => !row.leadGrantId || coverStoredIds(row.taskIds).every(id => coverStoredIds(row.leadTaskIds).includes(id)) && coverStoredIds(row.procedureVersionIds).every(id => coverStoredIds(row.leadProcedureVersionIds).includes(id)));
  if (!valid.length) return null;
  const taskIds = [...new Set(valid.flatMap(row => coverStoredIds(row.taskIds)))].sort(), procedureVersionIds = [...new Set(valid.flatMap(row => coverStoredIds(row.procedureVersionIds)))].sort();
  const expiresAt = new Date(Math.min(...valid.map(row => Math.min(row.endsAt.getTime(), row.leadExpiresAt?.getTime() ?? Infinity)))).toISOString();
  const generation = createHash("sha256").update(JSON.stringify(valid.map(row => ({ id: row.id, tasks: coverStoredIds(row.taskIds), procedures: coverStoredIds(row.procedureVersionIds), startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), leadGrantId: row.leadGrantId, leadExpiresAt: row.leadExpiresAt?.toISOString() ?? null })))).digest("hex");
  return { ids: valid.map(row => row.id), taskIds, procedureVersionIds, expiresAt, generation };
}
export async function assertCoverTaskScope(database: CoverReader, access: WorkspaceAccess, actor: WorkspaceActor, taskId: string, at: Date) {
  if (access.role !== "cover") return;
  const current = await activeServiceCover(database, actor.id, access.id, at);
  if (!current?.taskIds.includes(taskId)) throw new WorkspaceAccessError(403, "This task is outside your current timed cover. It may have expired or been revoked.");
}
export async function assertCoverProcedureScope(database: CoverReader, access: WorkspaceAccess, actor: WorkspaceActor, versionId: string, at: Date) {
  if (access.role !== "cover") return;
  const current = await activeServiceCover(database, actor.id, access.id, at);
  if (!current?.procedureVersionIds.includes(versionId)) throw new WorkspaceAccessError(403, "This procedure version is outside your current timed cover.");
}
