import "server-only";
import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import type { WorkspaceActor } from "@/lib/workspaces/access";

export async function governanceGet<T extends { workspaceId: string }>(request: Request, context: { params: Promise<T> }, work: (actor: WorkspaceActor, params: T) => Promise<unknown>) {
  try { const { user } = await requireSession(request.headers); return artworkJson(await work(user, await context.params)); }
  catch (error) { return workspaceApiError(error); }
}
export async function governancePost<T extends { workspaceId: string }>(request: Request, context: { params: Promise<T> }, work: (actor: WorkspaceActor, params: T, input: unknown) => Promise<unknown>) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    return artworkJson(await work(user, await context.params, await readJson(request, 16_384)));
  } catch (error) { return workspaceApiError(error); }
}
