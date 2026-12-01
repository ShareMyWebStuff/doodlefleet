import "server-only";

import type { PrismaClient } from "@/generated/prisma/client";
import { assertSellerActor, type ResourceActor } from "@/lib/auth/access-policy";

type WorkspaceDatabase = Pick<PrismaClient, "workspace" | "user">;
const workspaceSelect = { id: true, ownerId: true } as const;

// The actor must come from a verified session, never submitted ownership fields.
// Historical admin-owned workspaces are retained but confer no seller access.
export async function resolvePersonalWorkspace(database: WorkspaceDatabase, actor: ResourceActor) {
  assertSellerActor(actor);
  const where = { ownerId: actor.id };
  const existing = await database.workspace.findUnique({ where, select: workspaceSelect });
  if (existing) return existing;

  const owner = await database.user.findUnique({ where: { id: actor.id }, select: { name: true } });
  const name = `${(owner?.name || "Your").slice(0, 188)}'s workspace`;
  try {
    return await database.workspace.create({ data: { ...where, name }, select: workspaceSelect });
  } catch (error) {
    // Two first requests can both miss the read. The unique owner constraint
    // chooses one winner; the other request reads that same committed workspace.
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const winner = await database.workspace.findUnique({ where, select: workspaceSelect });
      if (winner) return winner;
    }
    throw error;
  }
}
