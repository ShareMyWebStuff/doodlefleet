import "server-only";

import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { WorkspaceAccessError, withWorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";

const draftSelect = { id: true, title: true, status: true, createdAt: true, updatedAt: true } as const;

function draftTitle(input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new WorkspaceAccessError(400, "Provide a draft title.");
  }
  if (Object.keys(input).some((field) => field !== "title")) {
    throw new WorkspaceAccessError(400, "Only the draft title can be changed.");
  }
  const title = (input as Record<string, unknown>).title;
  if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
    throw new WorkspaceAccessError(400, "Enter a title of up to 200 characters.");
  }
  return title.trim();
}

function validateDraftId(id: string) {
  if (typeof id !== "string" || !id || id.length > 200) throw new WorkspaceAccessError(404, "Draft not found.");
}

// Explicit scoped operations leave every legacy seller endpoint personal.
// No publication, delete, credentials, order data or other resources are exposed.
export function createDraftRepository(database: PrismaClient) {
  return {
    list(actor: WorkspaceActor, workspaceId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "read", (transaction) => transaction.listing.findMany({
        where: { workspaceId, status: "draft" }, select: draftSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 100,
      }));
    },
    get(actor: WorkspaceActor, workspaceId: string, id: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "read", async (transaction) => {
        validateDraftId(id);
        const draft = await transaction.listing.findFirst({ where: { id, workspaceId, status: "draft" }, select: draftSelect });
        if (!draft) throw new WorkspaceAccessError(404, "Draft not found.");
        return draft;
      });
    },
    create(actor: WorkspaceActor, workspaceId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "edit", (transaction, access) => transaction.listing.create({
        data: { id: randomUUID(), workspaceId, ownerId: access.ownerId, title: draftTitle(input), status: "draft" },
        select: draftSelect,
      }));
    },
    update(actor: WorkspaceActor, workspaceId: string, id: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (transaction) => {
        validateDraftId(id);
        const title = draftTitle(input);
        const changed = await transaction.listing.updateMany({ where: { id, workspaceId, status: "draft" }, data: { title, updatedAt: new Date() } });
        if (changed.count !== 1) throw new WorkspaceAccessError(404, "Draft not found.");
        return transaction.listing.findFirstOrThrow({ where: { id, workspaceId, status: "draft" }, select: draftSelect });
      });
    },
  };
}
