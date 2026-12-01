import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { resolvePersonalWorkspace } from "@/lib/data/workspaces";

export type WorkspaceActor = {
  id: string;
  role?: string | null;
  emailVerified?: boolean;
  email?: string;
  banned?: boolean | null;
};

export type WorkspaceMemberRole = "operator" | "reviewer";
export type WorkspaceRole = "owner" | WorkspaceMemberRole;
export type WorkspacePermission = "read" | "edit" | "manage";
export type WorkspaceAccess = { id: string; name: string; ownerId: string; role: WorkspaceRole };
type AccessDatabase = Pick<Prisma.TransactionClient, "user" | "workspace" | "workspaceMembership">;

export class WorkspaceAccessError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "WorkspaceAccessError";
  }
}

function assertVerifiedActor(actor: WorkspaceActor) {
  if (!actor.id || actor.emailVerified !== true || actor.banned || !["seller", "admin"].includes(actor.role ?? "")) {
    throw new WorkspaceAccessError(403, "A verified account is required.");
  }
}

// The caller supplies a session user, never a user ID or role from form data.
// A fresh database read also catches bans, verification and platform-role changes.
export async function getVerifiedWorkspaceActor(database: Pick<Prisma.TransactionClient, "user">, actor: WorkspaceActor) {
  assertVerifiedActor(actor);
  const current = await database.user.findUnique({
    where: { id: actor.id },
    select: { id: true, name: true, email: true, emailVerified: true, role: true, banned: true },
  });
  if (!current) throw new WorkspaceAccessError(403, "A verified account is required.");
  assertVerifiedActor(current);
  return current;
}

function validateWorkspaceId(workspaceId: string) {
  if (typeof workspaceId !== "string" || !workspaceId || workspaceId.length > 200) {
    throw new WorkspaceAccessError(403, "Workspace access is unavailable.");
  }
}

export async function listAccessibleWorkspaces(database: PrismaClient, actor: WorkspaceActor): Promise<WorkspaceAccess[]> {
  const current = await getVerifiedWorkspaceActor(database, actor);
  if (current.role === "seller") await resolvePersonalWorkspace(database, current);
  const workspaces = await database.workspace.findMany({
    where: {
      OR: [
        ...(current.role === "seller" ? [{ ownerId: current.id }] : []),
        { memberships: { some: { userId: current.id, role: { in: ["operator", "reviewer"] } } } },
      ],
    },
    select: { id: true, name: true, ownerId: true, memberships: { where: { userId: current.id }, select: { role: true } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return workspaces.map((workspace) => ({
    id: workspace.id, name: workspace.name, ownerId: workspace.ownerId,
    role: workspace.ownerId === current.id && current.role === "seller"
      ? "owner" : workspace.memberships[0].role as WorkspaceMemberRole,
  }));
}

// Never cache a grant across requests. Admin is a platform role, not workspace access.
export async function getWorkspaceAccess(database: AccessDatabase, actor: WorkspaceActor, workspaceId: string): Promise<WorkspaceAccess> {
  validateWorkspaceId(workspaceId);
  const current = await getVerifiedWorkspaceActor(database, actor);
  const workspace = await database.workspace.findUnique({
    where: { id: workspaceId }, select: { id: true, name: true, ownerId: true },
  });
  if (!workspace) throw new WorkspaceAccessError(403, "Workspace access is unavailable.");
  if (workspace.ownerId === current.id && current.role === "seller") return { ...workspace, role: "owner" };
  const membership = await database.workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: current.id } }, select: { role: true },
  });
  if (!membership || !["operator", "reviewer"].includes(membership.role)) {
    throw new WorkspaceAccessError(403, "Workspace access is unavailable.");
  }
  return { ...workspace, role: membership.role as WorkspaceMemberRole };
}

export async function lockWorkspace(transaction: Prisma.TransactionClient, workspaceId: string) {
  validateWorkspaceId(workspaceId);
  await transaction.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId} FOR UPDATE`;
}

// Revocation and writes acquire the same lock. A write cannot pass a stale grant
// and commit after a completed revoke; an already-open form must reauthorize.
export async function withWorkspaceAccess<T>(
  database: PrismaClient,
  actor: WorkspaceActor,
  workspaceId: string,
  permission: WorkspacePermission,
  callback: (transaction: Prisma.TransactionClient, access: WorkspaceAccess) => Promise<T>,
): Promise<T> {
  assertVerifiedActor(actor);
  return database.$transaction(async (transaction) => {
    await lockWorkspace(transaction, workspaceId);
    const access = await getWorkspaceAccess(transaction, actor, workspaceId);
    if ((permission === "manage" && access.role !== "owner") || (permission === "edit" && access.role === "reviewer")) {
      throw new WorkspaceAccessError(403, "You do not have permission to perform this action.");
    }
    return callback(transaction, access);
  });
}
