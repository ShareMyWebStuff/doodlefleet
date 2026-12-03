import "server-only";
import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import type { WorkspaceActor } from "@/lib/workspaces/access";

/** Shared transport only. Every domain method rechecks its exact shop authority. */
export async function orderWorkflowPost<T extends { workspaceId: string; orderId: string }>(request: Request, context: { params: Promise<T> }, work: (actor: WorkspaceActor, params: T, input: unknown) => Promise<unknown>) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const params = await context.params;
    const input = await readJson(request, 32_768);
    return artworkJson(await work(user, params, input));
  } catch (error) { return workspaceApiError(error); }
}

export async function orderWorkflowGet<T extends { workspaceId: string; orderId: string }>(request: Request, context: { params: Promise<T> }, work: (actor: WorkspaceActor, params: T) => Promise<unknown>) {
  try {
    const { user } = await requireSession(request.headers);
    return artworkJson(await work(user, await context.params));
  } catch (error) { return workspaceApiError(error); }
}
