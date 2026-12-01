import "server-only";

import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { WorkspaceAccessError, withWorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";

const shopSelect = { id: true, name: true, createdAt: true, updatedAt: true } as const;

export function createShopRepository(database: PrismaClient) {
  return {
    list(actor: WorkspaceActor, workspaceId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", (transaction) => transaction.shop.findMany({
        where: { workspaceId }, select: shopSelect, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 20,
      }));
    },
    create(actor: WorkspaceActor, workspaceId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", (transaction, access) => {
        if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((field) => field !== "name")) {
          throw new WorkspaceAccessError(400, "Provide a local shop name only.");
        }
        const name = (input as Record<string, unknown>).name;
        if (typeof name !== "string" || !name.trim() || name.trim().length > 120) {
          throw new WorkspaceAccessError(400, "Enter a shop name of up to 120 characters.");
        }
        return transaction.shop.create({ data: { id: randomUUID(), workspaceId, ownerId: access.ownerId, name: name.trim() }, select: shopSelect });
      });
    },
  };
}
