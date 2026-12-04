import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { assertWorkspacePermission, getWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";

export async function assertFeedAuthorityInTransaction(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string) {
  const access = await getWorkspaceAccess(tx, actor, workspaceId);
  assertWorkspacePermission(access, "product-feeds:manage");
  return access;
}
export async function feedShop(tx: Prisma.TransactionClient, workspaceId: string, shopId: string) {
  const shop = await tx.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true, name: true } });
  if (!shop) throw new WorkspaceAccessError(404, "Shop not found in this workspace.");
  return shop;
}
