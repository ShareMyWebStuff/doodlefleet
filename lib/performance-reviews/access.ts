import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { accessibleTransactionShops, getTransactionAccess } from "@/lib/transactions/access";
import { lockWorkspace, type WorkspaceActor } from "@/lib/workspaces/access";
import type { ReviewPerson } from "./workflow-policy";

export type PerformanceAccess = Awaited<ReturnType<typeof getTransactionAccess>>;
export async function withPerformanceScope<T>(database: PrismaClient, actor: WorkspaceActor, workspaceId: string, at: Date, work: (tx: Prisma.TransactionClient) => Promise<T>) {
  return database.$transaction(async (tx) => {
    await lockWorkspace(tx, workspaceId);
    await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true)`;
    // Reads and already-open forms use the same current grant check as PP-039.
    await accessibleTransactionShops(tx, actor, workspaceId, at);
    return work(tx);
  }, { timeout: 60_000 });
}
export async function performancePeople(tx: Prisma.TransactionClient, scope: PerformanceAccess, shopIds: string[], at: Date): Promise<ReviewPerson[]> {
  const people: ReviewPerson[] = [{ id: scope.owner.id, name: scope.owner.name, role: "owner" }];
  const grants = await tx.transactionFinanceGrant.findMany({ where: { workspaceId: scope.access.id, shopId: { in: shopIds }, revokedAt: null, expiresAt: { gt: at } }, select: { userId: true } });
  const members = await tx.workspaceMembership.findMany({ where: { workspaceId: scope.access.id, role: "operator", userId: { in: [...new Set(grants.map((grant) => grant.userId))] }, user: { emailVerified: true, banned: false, role: { in: ["seller", "admin"] } } }, select: { user: { select: { id: true, name: true } } } });
  people.push(...members.map((member) => ({ ...member.user, role: "operator" as const })));
  return people.sort((left, right) => left.role === right.role ? left.name.localeCompare(right.name) || left.id.localeCompare(right.id) : left.role === "owner" ? -1 : 1);
}
