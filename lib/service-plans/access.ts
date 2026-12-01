import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { WorkspaceActor } from "@/lib/workspaces/access";

export type ServicePlanActor = WorkspaceActor;
export class ServicePlanError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = "ServicePlanError"; }
}
export const planEngagementSelect = {
  id: true, workspaceId: true, merchantUserId: true,
  proposal: { select: { merchantOwnerName: true, merchantOwnerEmail: true } },
  workspace: { select: { id: true, name: true, ownerId: true } },
  invitation: { select: { acceptedAt: true, acceptedById: true } },
  representativeGrant: { select: { userId: true, active: true, user: { select: { id: true, name: true, email: true, role: true, emailVerified: true, banned: true } } } },
} as const satisfies Prisma.ServiceEngagementSelect;
export type PlanEngagement = Prisma.ServiceEngagementGetPayload<{ select: typeof planEngagementSelect }>;
export type PlanAccess = {
  engagement: PlanEngagement; role: "merchant" | "representative";
  user: { id: string; name: string; email: string; role: string; emailVerified: boolean; banned: boolean };
  representative: { id: string; name: string } | null;
};

export async function verifiedPlanActor(database: Pick<Prisma.TransactionClient, "user">, actor: ServicePlanActor) {
  if (!actor.id || actor.emailVerified !== true || actor.banned || !["seller", "admin"].includes(actor.role ?? "")) throw new ServicePlanError(403, "A verified account is required.");
  const current = await database.user.findUnique({ where: { id: actor.id }, select: { id: true, name: true, email: true, role: true, emailVerified: true, banned: true } });
  if (!current || !current.emailVerified || current.banned || !["seller", "admin"].includes(current.role)) throw new ServicePlanError(403, "A verified account is required.");
  return current;
}

export function currentRepresentative(engagement: PlanEngagement) {
  const grant = engagement.representativeGrant;
  const user = grant?.user;
  return grant?.active && user?.emailVerified && !user.banned && ["seller", "admin"].includes(user.role)
    && user.id !== engagement.merchantUserId && user.email.trim().toLowerCase() !== engagement.proposal.merchantOwnerEmail
    ? { id: user.id, name: user.name } : null;
}

export function isLinkedMerchant(engagement: PlanEngagement, user: { id: string; role: string }) {
  return user.role === "seller" && engagement.merchantUserId === user.id && engagement.workspace?.ownerId === user.id
    && engagement.invitation?.acceptedAt !== null && engagement.invitation?.acceptedAt !== undefined
    && engagement.invitation.acceptedById === user.id;
}

export async function requireServicePlanAccess(database: Pick<Prisma.TransactionClient, "user" | "serviceEngagement">, actor: ServicePlanActor, engagementId: string): Promise<PlanAccess> {
  if (typeof engagementId !== "string" || !engagementId || engagementId.length > 200) throw new ServicePlanError(403, "Service plan access is unavailable.");
  const user = await verifiedPlanActor(database, actor);
  const engagement = await database.serviceEngagement.findUnique({ where: { id: engagementId }, select: planEngagementSelect });
  if (!engagement) throw new ServicePlanError(403, "Service plan access is unavailable.");
  const representative = currentRepresentative(engagement);
  const role = isLinkedMerchant(engagement, user) ? "merchant" : representative?.id === user.id ? "representative" : null;
  if (!role) throw new ServicePlanError(403, "An explicit engagement assignment or redeemed merchant ownership is required.");
  return { engagement, user, representative, role };
}

export async function withServicePlanAccess<T>(database: PrismaClient, actor: ServicePlanActor, engagementId: string, callback: (transaction: Prisma.TransactionClient, access: PlanAccess) => Promise<T>): Promise<T> {
  if (typeof engagementId !== "string" || !engagementId || engagementId.length > 200) throw new ServicePlanError(403, "Service plan access is unavailable.");
  return database.$transaction(async (transaction) => {
    // Representative assignment/revocation takes this same row lock. Recheck
    // the account and scope after acquiring it, including for idempotent retries.
    await transaction.$queryRaw`SELECT id FROM service_engagements WHERE id=${engagementId} FOR UPDATE`;
    return callback(transaction, await requireServicePlanAccess(transaction, actor, engagementId));
  });
}
