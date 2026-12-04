import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { currentRepresentative, isLinkedMerchant, planEngagementSelect } from "@/lib/service-plans/access";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, lockWorkspace, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import type { WorkloadContext, WorkloadPermissions } from "./policy";

export async function requireWorkloadAccess(tx: Prisma.TransactionClient, actor: WorkspaceActor, engagementId: string, at: Date) {
  const person = await getVerifiedWorkspaceActor(tx, actor);
  const engagement = await tx.serviceEngagement.findUnique({ where: { id: engagementId }, select: planEngagementSelect });
  if (!engagement?.workspace || !engagement.merchantUserId || !engagement.invitation?.acceptedAt || engagement.invitation.acceptedById !== engagement.merchantUserId) throw new WorkspaceAccessError(403, "A linked merchant engagement is required.");
  const representative = currentRepresentative(engagement), isLead = representative?.id === person.id;
  let workspaceAccess: WorkspaceAccess | null = null;
  try { workspaceAccess = await getWorkspaceAccess(tx, person, engagement.workspace.id, { at, allowCover: true }); } catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; }
  const memberOperator = workspaceAccess?.role === "operator", cover = workspaceAccess?.role === "cover", merchant = isLinkedMerchant(engagement, person);
  if (!isLead && !memberOperator && !cover && !merchant) throw new WorkspaceAccessError(403, "An active operator, selected cover assignment or exact service-lead assignment is required.");
  const context: WorkloadContext = { engagementId, workspaceId: engagement.workspace.id, workspaceName: engagement.workspace.name, merchantName: engagement.proposal.merchantOwnerName, representativeName: representative?.name ?? null, role: isLead ? "lead" : memberOperator ? "operator" : cover ? "cover" : "owner" };
  const permissions: WorkloadPermissions = { canRecordEffort: memberOperator || cover, canManageRates: isLead, canReport: isLead, canEditProcedures: memberOperator, canRecordQuality: memberOperator, canAllocateRevenue: isLead };
  return { context, person, engagement, workspaceAccess, permissions, isLead, memberOperator, cover };
}
export type WorkloadAccess = Awaited<ReturnType<typeof requireWorkloadAccess>>;
export async function withWorkloadAccess<T>(database: PrismaClient, actor: WorkspaceActor, engagementId: string, now: () => Date, work: (tx: Prisma.TransactionClient, access: WorkloadAccess, at: Date) => Promise<T>) {
  if (typeof engagementId !== "string" || !engagementId || engagementId.length > 200) throw new WorkspaceAccessError(403, "Service engagement access is unavailable.");
  return database.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM service_engagements WHERE id=${engagementId} FOR UPDATE`;
    let access = await requireWorkloadAccess(tx, actor, engagementId, now());
    await lockWorkspace(tx, access.context.workspaceId);
    const at = now();
    access = await requireWorkloadAccess(tx, actor, engagementId, at);
    await assertHandoverConnectionOpen(tx, access.context.workspaceId);
    await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true),set_config('peppypress.workload_actor',${access.person.id},true),set_config('peppypress.workload_now',${at.toISOString()},true)`;
    return work(tx, access, at);
  }, { timeout: 30_000 });
}
export function requireWorkloadPermission(access: WorkloadAccess, permission: keyof WorkloadPermissions) { if (!access.permissions[permission]) throw new WorkspaceAccessError(403, permission === "canReport" || permission === "canManageRates" || permission === "canAllocateRevenue" ? "Only the currently assigned PP-008 service lead may access internal rates, revenue allocations or labour reporting." : "This current assignment does not authorise that service action."); }
