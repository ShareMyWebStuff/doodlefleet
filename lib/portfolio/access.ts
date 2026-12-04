import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { assertWorkspacePermission, getVerifiedWorkspaceActor, getWorkspaceAccess, listAccessibleWorkspaces, lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import type { PortfolioPermissions } from "./workflow-policy";
export async function portfolioTablesAvailable(tx: Pick<Prisma.TransactionClient, "$queryRaw">) { const rows = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.portfolio_examples') IS NOT NULL AS present`; return rows[0]?.present === true; }
export async function getPortfolioAccess(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, at: Date) {
  const person = await getVerifiedWorkspaceActor(tx, actor), access = await getWorkspaceAccess(tx, person, workspaceId); assertWorkspacePermission(access, "artwork:read");
  const merchant = await tx.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { owner: { select: { role: true, emailVerified: true, banned: true } } } });
  if (merchant.owner.role !== "seller" || !merchant.owner.emailVerified || merchant.owner.banned) throw new WorkspaceAccessError(403, "The current merchant owner is no longer authorised.");
  const owner = access.role === "owner";
  const grant = owner ? null : await tx.portfolioOperatorGrant.findFirst({ where: { workspaceId, userId: person.id, revokedAt: null, expiresAt: { gt: at } }, orderBy: [{ canPublish: "desc" }, { createdAt: "desc" }, { id: "asc" }] });
  if (!owner && (access.role !== "operator" || !grant)) throw new WorkspaceAccessError(403, "The merchant must explicitly grant portfolio preparation or publication access to this Operator.");
  const permissions: PortfolioPermissions = { canEdit: true, canConsent: owner, canApprove: owner, canPublish: owner || grant?.canPublish === true, canWithdraw: owner, canManageGrants: owner };
  return { actor: person, access, grant, permissions };
}
export type PortfolioScope = Awaited<ReturnType<typeof getPortfolioAccess>>;
export async function withPortfolioAccess<T>(database: PrismaClient, actor: WorkspaceActor, workspaceId: string, at: Date, work: (tx: Prisma.TransactionClient, scope: PortfolioScope) => Promise<T>) {
  return database.$transaction(async (tx) => { await lockWorkspace(tx, workspaceId); await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true)`; return work(tx, await getPortfolioAccess(tx, actor, workspaceId, at)); }, { timeout: 60_000 });
}
export function requirePortfolioPermission(scope: PortfolioScope, permission: keyof PortfolioPermissions) { if (!scope.permissions[permission]) throw new WorkspaceAccessError(403, permission === "canConsent" || permission === "canApprove" || permission === "canWithdraw" ? "Only the current merchant owner may record consent, approve public use or withdraw it." : "The merchant must explicitly authorise this portfolio action."); }
export async function portfolioNavigation(database: PrismaClient, actor: WorkspaceActor, at = new Date()) {
  if (!await portfolioTablesAvailable(database)) return [] as string[];
  const workspaces = await listAccessibleWorkspaces(database, actor), result: string[] = [];
  for (const workspace of workspaces) { if (workspace.role === "reviewer") continue; try { await database.$transaction((tx) => getPortfolioAccess(tx, actor, workspace.id, at)); result.push(workspace.id); } catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; } }
  return result;
}
