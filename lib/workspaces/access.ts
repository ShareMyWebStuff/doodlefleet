import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { resolvePersonalWorkspace } from "@/lib/data/workspaces";
import { assertNotRestoreTarget } from "@/lib/restore/isolation";
import { activeServiceCover, activeServiceCoverWorkspaceIds } from "@/lib/service-workload/cover-access";

export type WorkspaceActor = {
  id: string;
  role?: string | null;
  emailVerified?: boolean;
  email?: string;
  banned?: boolean | null;
};

export type WorkspaceMemberRole = "operator" | "reviewer";
export type WorkspaceRole = "owner" | WorkspaceMemberRole | "cover";
export type WorkspacePermission = "supplier-fallback:read" | "supplier-fallback:manage" | "storefront-pilot:read" | "storefront-pilot:manage" | "ebay-pilot:read" | "ebay-pilot:configure" | "paid-campaigns:read" | "paid-campaigns:draft" | "paid-campaigns:manage" | "marketing-email:read" | "marketing-email:draft" | "marketing-email:manage" | "product-feeds:read" | "product-feeds:manage" | "social-posts:read" | "social-posts:manage" | "social-posts:authorize" | "content-calendar:read" | "content-calendar:edit" | "brand-guides:read" | "brand-guides:edit" | "brand-guides:authorize" | "read" | "edit" | "manage" | "tasks:read" | "tasks:manage" | "approvals:read" | "approvals:request" | "approvals:authorize" | "briefs:read" | "briefs:edit" | "briefs:work" | "briefs:submit" | "briefs:authorize" | "shop-checklists:read" | "shop-checklists:manage" | "artwork:read" | "artwork:upload" | "artwork:rights" | "artwork:review" | "mockups:read" | "mockups:edit" | "scenes:read" | "scenes:render" | "scenes:approve" | "media:read" | "media:edit" | "media:approve" | "personalisation:read" | "personalisation:edit" | "products:read" | "products:edit" | "suppliers:read" | "suppliers:edit" | "collections:read" | "collections:edit" | "sets:purchase" | "pricing:read" | "pricing:edit" | "pricing:sales";
export type WorkspaceCoverScope = { ids: string[]; taskIds: string[]; procedureVersionIds: string[]; expiresAt: string; generation: string };
export type WorkspaceAccess = { id: string; name: string; ownerId: string; role: WorkspaceRole; cover?: WorkspaceCoverScope };
type AccessDatabase = Pick<Prisma.TransactionClient, "user" | "workspace" | "workspaceMembership"> & Partial<Pick<Prisma.TransactionClient, "$queryRaw">>;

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
export async function getVerifiedWorkspaceActor(database: Pick<Prisma.TransactionClient, "user"> & Partial<Pick<Prisma.TransactionClient, "$queryRaw">>, actor: WorkspaceActor) {
  assertVerifiedActor(actor);
  // Isolated backup rehearsals retain real source references and queue rows.
  // They must never use those references for workspace work or private files.
  if (database.$queryRaw) await assertNotRestoreTarget(database as Pick<Prisma.TransactionClient, "$queryRaw">);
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

export async function listAccessibleWorkspaces(database: PrismaClient, actor: WorkspaceActor, options: { at?: Date; includeCover?: boolean } = {}): Promise<WorkspaceAccess[]> {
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
  const result: WorkspaceAccess[] = workspaces.map((workspace) => ({
    id: workspace.id, name: workspace.name, ownerId: workspace.ownerId,
    role: workspace.ownerId === current.id && current.role === "seller"
      ? "owner" : workspace.memberships[0].role as WorkspaceMemberRole,
  }));
  if (options.includeCover) {
    const at = options.at ?? new Date();
    for (const workspaceId of await activeServiceCoverWorkspaceIds(database, current.id, at)) {
      if (result.some(workspace => workspace.id === workspaceId)) continue;
      try { result.push(await getWorkspaceAccess(database, current, workspaceId, { at, allowCover: true })); }
      catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; }
    }
  }
  return result.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
}

// Never cache a grant across requests. Admin is a platform role, not workspace access.
export async function getWorkspaceAccess(database: AccessDatabase, actor: WorkspaceActor, workspaceId: string, options: { at?: Date; allowCover?: boolean } = {}): Promise<WorkspaceAccess> {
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
    if (options.allowCover) {
      const cover = await activeServiceCover(database, current.id, workspaceId, options.at ?? new Date());
      if (cover) return { ...workspace, role: "cover", cover };
    }
    throw new WorkspaceAccessError(403, "Workspace access is unavailable.");
  }
  return { ...workspace, role: membership.role as WorkspaceMemberRole };
}

export async function lockWorkspace(transaction: Prisma.TransactionClient, workspaceId: string) {
  validateWorkspaceId(workspaceId);
  await transaction.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId} FOR UPDATE`;
}

// Task evidence and operational notes are a distinct grant from reviewing
// drafts. Reviewers deliberately retain only the existing draft read access.
export function assertWorkspacePermission(access: WorkspaceAccess, permission: WorkspacePermission): void {
  if (access.role === "cover") {
    if (access.cover && ["tasks:read", "tasks:manage"].includes(permission)) return;
    throw new WorkspaceAccessError(403, "This timed cover permits only the explicitly handed-over work.");
  }
  const permitted: Record<WorkspacePermission, readonly WorkspaceRole[]> = {
    "supplier-fallback:read": ["owner", "operator"],
    "supplier-fallback:manage": ["owner"],
    "storefront-pilot:read": ["owner", "operator"],
    "storefront-pilot:manage": ["owner"],
    "ebay-pilot:read": ["owner", "operator"],
    "ebay-pilot:configure": ["owner"],
    "paid-campaigns:read": ["owner", "operator", "reviewer"],
    "paid-campaigns:draft": ["owner", "operator"],
    "paid-campaigns:manage": ["owner"],
    "marketing-email:read": ["owner", "operator", "reviewer"],
    "marketing-email:draft": ["owner", "operator"],
    "marketing-email:manage": ["owner"],
    "product-feeds:read": ["owner", "operator"],
    "product-feeds:manage": ["owner"],
    "social-posts:read": ["owner", "operator"],
    "social-posts:manage": ["owner", "operator"],
    "social-posts:authorize": ["owner"],
    "content-calendar:read": ["owner", "operator", "reviewer"],
    "content-calendar:edit": ["owner", "operator"],
    "brand-guides:read": ["owner", "operator", "reviewer"],
    "brand-guides:edit": ["owner", "operator"],
    "brand-guides:authorize": ["owner"],
    read: ["owner", "operator", "reviewer"],
    edit: ["owner", "operator"],
    manage: ["owner"],
    "tasks:read": ["owner", "operator"],
    "tasks:manage": ["owner", "operator"],
    "approvals:read": ["owner", "operator", "reviewer"],
    "approvals:request": ["owner", "operator"],
    "approvals:authorize": ["owner"],
    "briefs:read": ["owner", "operator", "reviewer"],
    "briefs:edit": ["owner", "operator"],
    "briefs:work": ["owner", "operator"],
    "briefs:submit": ["owner", "operator"],
    "briefs:authorize": ["owner"],
    "shop-checklists:read": ["owner", "reviewer"],
    "shop-checklists:manage": ["owner"],
    "artwork:read": ["owner", "operator"],
    "artwork:upload": ["owner", "operator"],
    "artwork:rights": ["owner", "operator"],
    "artwork:review": ["owner"],
    "mockups:read": ["owner", "operator"],
    "mockups:edit": ["owner", "operator"],
    "scenes:read": ["owner", "operator"],
    "scenes:render": ["owner", "operator"],
    "scenes:approve": ["owner"],
    "media:read": ["owner", "operator"],
    "media:edit": ["owner", "operator"],
    "media:approve": ["owner"],
    "personalisation:read": ["owner", "operator"],
    "personalisation:edit": ["owner", "operator"],
    "products:read": ["owner", "operator"],
    "products:edit": ["owner", "operator"],
    "suppliers:read": ["owner", "operator"],
    "suppliers:edit": ["owner", "operator"],
    "collections:read": ["owner", "operator"],
    "collections:edit": ["owner", "operator"],
    "sets:purchase": ["owner"],
    "pricing:read": ["owner", "operator"],
    "pricing:edit": ["owner", "operator"],
    "pricing:sales": ["owner"],
  };
  if (!permitted[permission]?.includes(access.role)) {
    throw new WorkspaceAccessError(403, "You do not have permission to perform this action.");
  }
}

// Revocation and writes acquire the same lock. A write cannot pass a stale grant
// and commit after a completed revoke; an already-open form must reauthorize.
export async function withWorkspaceAccess<T>(
  database: PrismaClient,
  actor: WorkspaceActor,
  workspaceId: string,
  permission: WorkspacePermission,
  callback: (transaction: Prisma.TransactionClient, access: WorkspaceAccess) => Promise<T>,
  options: { at?: Date; now?: () => Date } = {},
): Promise<T> {
  assertVerifiedActor(actor);
  return database.$transaction(async (transaction) => {
    await lockWorkspace(transaction, workspaceId);
    const access = await getWorkspaceAccess(transaction, actor, workspaceId, { at: options.now?.() ?? options.at, allowCover: permission === "tasks:read" || permission === "tasks:manage" });
    assertWorkspacePermission(access, permission);
    return callback(transaction, access);
  });
}
