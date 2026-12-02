import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { artworkFields, artworkInteger } from "@/lib/artwork/policy";
import { assertWorkspacePermission, getWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";

export type PreviewSettings = { maxEdge: 512 | 1024 | 1600; format: "png"; fit: "inside"; withoutEnlargement: true };
export function normalizePreviewSettings(value: unknown = {}): PreviewSettings {
  const input = artworkFields(value, ["maxEdge", "format", "fit", "withoutEnlargement"]);
  const maxEdge = input.maxEdge ?? 1600;
  if (![512, 1024, 1600].includes(maxEdge as number) || (input.format !== undefined && input.format !== "png") || (input.fit !== undefined && input.fit !== "inside") || (input.withoutEnlargement !== undefined && input.withoutEnlargement !== true)) throw new WorkspaceAccessError(400, "Choose a 512, 1024 or 1600 pixel PNG preview without enlargement.");
  return { maxEdge: maxEdge as PreviewSettings["maxEdge"], format: "png", fit: "inside", withoutEnlargement: true };
}
export function renderPage(value: unknown): number {
  const number = typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value ?? 1;
  return artworkInteger(number, "jobs page", 1_000_000, 1);
}

// A queued grant is checked again when claimed and when committed. A later
// valid batch or explicit retry may authorise an already deduplicated output.
// Callers acquire the workspace lock before using this helper for a mutation.
export async function findRenderAuthority(transaction: Prisma.TransactionClient, workspaceId: string, renderId: string, permission: "artwork:upload" | "scenes:render" = "artwork:upload"): Promise<WorkspaceActor | null> {
  const candidates = await transaction.$queryRaw<{ id: string; role: string; emailVerified: boolean; banned: boolean }[]>`
    SELECT DISTINCT u.id, u.role, u."emailVerified", u.banned
    FROM "user" u
    JOIN (
      SELECT j.requester_id AS actor_id FROM render_job_items i
      JOIN render_jobs j ON j.id = i.job_id AND j.workspace_id = i.workspace_id
      WHERE i.render_id = ${renderId}::uuid AND i.workspace_id = ${workspaceId}
      UNION
      SELECT r.actor_id FROM render_retries r WHERE r.render_id = ${renderId}::uuid AND r.workspace_id = ${workspaceId}
    ) actors ON actors.actor_id = u.id
    JOIN workspaces w ON w.id = ${workspaceId}
    LEFT JOIN workspace_memberships m ON m.workspace_id = w.id AND m.user_id = u.id
    WHERE u."emailVerified" = true AND u.banned = false AND (
      (u.role = 'seller' AND w.owner_id = u.id) OR (u.role IN ('seller','admin') AND m.role = 'operator')
    ) ORDER BY u.id LIMIT 1`;
  const actor = candidates[0];
  if (!actor) return null;
  try { assertWorkspacePermission(await getWorkspaceAccess(transaction, actor, workspaceId), permission); return actor; }
  catch (error) { if (error instanceof WorkspaceAccessError) return null; throw error; }
}
