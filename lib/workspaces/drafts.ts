import "server-only";

import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { WorkspaceAccessError, withWorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { recordInitialListingVersion, updateListingForApproval } from "@/lib/workspaces/approvals";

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
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (transaction, access) => {
        const listing = await transaction.listing.create({
          data: { id: randomUUID(), workspaceId, ownerId: access.ownerId, title: draftTitle(input), status: "draft" },
        });
        await recordInitialListingVersion(transaction, actor, listing);
        const { id, title, status, createdAt, updatedAt } = listing;
        return { id, title, status, createdAt, updatedAt };
      });
    },
    update(actor: WorkspaceActor, workspaceId: string, id: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (transaction) => {
        validateDraftId(id);
        const listing = await updateListingForApproval(transaction, actor, workspaceId, id, { title: draftTitle(input) }, true);
        const { title, status, createdAt, updatedAt } = listing;
        return { id, title, status, createdAt, updatedAt };
      });
    },
  };
}
