import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { emptyEbayPilotConfig, type EbayPilotConfigContent } from "./policy";
export async function requireEbayPilotAccess(tx: Prisma.TransactionClient, actor: WorkspaceActor, access: WorkspaceAccess, shopId: string) {
  if (!["owner", "operator"].includes(access.role)) throw new WorkspaceAccessError(403, "An explicit eBay pilot assignment is required.");
  const person = await getVerifiedWorkspaceActor(tx, actor), shop = await tx.shop.findFirst({ where: { id: shopId, workspaceId: access.id }, select: { id: true, name: true } });
  if (!shop) throw new WorkspaceAccessError(404, "Shop not found in this workspace.");
  const pilot = await tx.ebayPilot.findUnique({ where: { shopId }, include: { configurations: { orderBy: { number: "desc" }, take: 1 } } }), revision = pilot?.configurations.find(row => row.number === pilot.currentRevision) ?? null, config = revision?.content as unknown as EbayPilotConfigContent ?? { ...emptyEbayPilotConfig };
  if (access.role !== "owner" && (!pilot || config.responsibleId !== person.id)) throw new WorkspaceAccessError(403, "Only the owner or the owner's named, currently active workspace Operator may open this shop's eBay pilot. Membership or a platform role alone grants no pilot authority.");
  return { access, actor: person, shop, pilot, revision, config };
}
export type EbayPilotAccess = Awaited<ReturnType<typeof requireEbayPilotAccess>>;
export function withEbayPilotAccess<T>(database: PrismaClient, actor: WorkspaceActor, workspaceId: string, shopId: string, work: (tx: Prisma.TransactionClient, scope: EbayPilotAccess) => Promise<T>) { return withWorkspaceAccess(database, actor, workspaceId, "ebay-pilot:read", async (tx, access) => { await assertHandoverConnectionOpen(tx, workspaceId); return work(tx, await requireEbayPilotAccess(tx, actor, access, shopId)); }); }
export function requireEbayPilotOwner(scope: EbayPilotAccess) { if (scope.access.role !== "owner" || scope.actor.id !== scope.access.ownerId) throw new WorkspaceAccessError(403, "Only the merchant owner can configure this pilot, authorise an exact test operation or approve broader rollout."); }
