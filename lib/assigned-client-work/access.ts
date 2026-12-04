import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, lockWorkspace, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { workspaceMembershipAuditGeneration } from "@/lib/workspaces/membership-generation";
import { activeServiceCoverWorkspaceIds } from "@/lib/service-workload/cover-access";

export type AssignedMerchantAccess = {
  access: WorkspaceAccess; merchantName: string; membershipCreatedAt: string; membershipAuditId: string | null;
  coverGeneration?: string;
};

/** A desk request holds its source workspace locks in one stable order. Grant
 * revocations take the same locks; source queries cannot mix pre/post-revoke
 * counts or widen membership through an assignee field or platform role. */
export async function withAssignedClientAccess<T>(database: PrismaClient, actor: WorkspaceActor, work: (tx: Prisma.TransactionClient, actor: Awaited<ReturnType<typeof getVerifiedWorkspaceActor>>, scopes: AssignedMerchantAccess[]) => Promise<T>, options: { now?: () => Date } = {}) {
  return database.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true)`;
    const person = await getVerifiedWorkspaceActor(tx, actor);
    const candidates = await tx.workspaceMembership.findMany({ where: { userId: person.id, role: { in: ["operator", "reviewer"] }, workspace: { ownerId: { not: person.id } } }, select: { workspaceId: true }, orderBy: { workspaceId: "asc" } });
    const covered = await activeServiceCoverWorkspaceIds(tx, person.id, options.now?.() ?? new Date());
    for (const workspaceId of [...new Set([...candidates.map(row => row.workspaceId), ...covered])].sort()) await lockWorkspace(tx, workspaceId);
    const at = options.now?.() ?? new Date();
    const memberships = await tx.workspaceMembership.findMany({ where: { userId: person.id, workspaceId: { in: candidates.map((row) => row.workspaceId) }, role: { in: ["operator", "reviewer"] }, workspace: { ownerId: { not: person.id }, owner: { role: "seller", emailVerified: true, banned: false } } }, include: { workspace: { select: { name: true } } }, orderBy: { workspaceId: "asc" } });
    const scopes: AssignedMerchantAccess[] = [];
    for (const membership of memberships) {
      try {
        const access = await getWorkspaceAccess(tx, person, membership.workspaceId, { at });
        await assertHandoverConnectionOpen(tx, access.id);
        const generation = await workspaceMembershipAuditGeneration(tx, access.id, person.id);
        scopes.push({ access, merchantName: membership.workspace.name, membershipCreatedAt: membership.createdAt.toISOString(), membershipAuditId: generation });
      } catch (error) { if (!(error instanceof WorkspaceAccessError)) throw error; }
    }
    for (const workspaceId of covered) {
      if (scopes.some(scope => scope.access.id === workspaceId)) continue;
      try {
        const access = await getWorkspaceAccess(tx, person, workspaceId, { at, allowCover: true });
        if (access.role !== "cover" || !access.cover) continue;
        await assertHandoverConnectionOpen(tx, access.id);
        scopes.push({ access, merchantName: access.name, membershipCreatedAt: "timed-cover", membershipAuditId: null, coverGeneration: access.cover.generation });
      } catch (error) { if (!(error instanceof WorkspaceAccessError)) throw error; }
    }
    return work(tx, person, scopes);
  }, { timeout: 30_000 });
}
