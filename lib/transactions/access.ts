import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";

export async function transactionTablesAvailable(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.transaction_entries') IS NOT NULL AS present`;
  return rows[0]?.present === true;
}
export async function getTransactionAccess(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, shopId: string, at = new Date()) {
  const person = await getVerifiedWorkspaceActor(tx, actor), access = await getWorkspaceAccess(tx, person, workspaceId);
  const shop = await tx.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true, name: true } });
  if (!shop) throw new WorkspaceAccessError(404, "Shop not found in this workspace.");
  const workspace = await tx.workspace.findUniqueOrThrow({ where: { id: workspaceId }, include: { owner: true } });
  const owner = await getVerifiedWorkspaceActor(tx, workspace.owner), ownerAccess = await getWorkspaceAccess(tx, owner, workspaceId);
  if (ownerAccess.role !== "owner") throw new WorkspaceAccessError(403, "The current merchant owner is no longer authorised.");
  let grantId: string | null = null;
  if (access.role !== "owner") {
    if (access.role !== "operator") throw new WorkspaceAccessError(403, "An explicit shop finance reconciliation grant is required.");
    const grant = await tx.transactionFinanceGrant.findFirst({ where: { workspaceId, shopId, userId: person.id, revokedAt: null, expiresAt: { gt: at } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    if (!grant) throw new WorkspaceAccessError(403, "The owner must authorise this Operator for this shop's financial reconciliation.");
    grantId = grant.id;
  }
  return { actor: person, access, shop, owner, grantId };
}
export async function accessibleTransactionShops(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, at = new Date()) {
  const person = await getVerifiedWorkspaceActor(tx, actor), access = await getWorkspaceAccess(tx, person, workspaceId);
  if (access.role === "reviewer") throw new WorkspaceAccessError(403, "Reviewing drafts grants no access to financial transactions.");
  const ids = access.role === "owner" ? undefined : (await tx.transactionFinanceGrant.findMany({ where: { workspaceId, userId: person.id, revokedAt: null, expiresAt: { gt: at } }, select: { shopId: true } })).map((item) => item.shopId);
  if (ids && !ids.length) throw new WorkspaceAccessError(403, "The owner must explicitly authorise at least one shop for financial reconciliation.");
  const shops = await tx.shop.findMany({ where: { workspaceId, ...(ids ? { id: { in: ids } } : {}) }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  for (const shop of shops) await getTransactionAccess(tx, person, workspaceId, shop.id, at);
  return { actor: person, access, shops };
}
