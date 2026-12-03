import "server-only";
import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse, artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import type { WorkspaceActor } from "@/lib/workspaces/access";
import { getHandoverService } from "./runtime";

export async function handoverGet<T extends { workspaceId: string }>(request: Request, context: { params: Promise<T> }, work: (actor: WorkspaceActor, params: T) => Promise<unknown>) {
  try { const { user } = await requireSession(request.headers); return artworkJson(await work(user, await context.params)); }
  catch (error) { return workspaceApiError(error); }
}
export async function handoverPost<T extends { workspaceId: string }>(request: Request, context: { params: Promise<T> }, work: (actor: WorkspaceActor, params: T, input: unknown) => Promise<unknown>) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    return artworkJson(await work(user, await context.params, await readJson(request, 65_536)));
  } catch (error) { return workspaceApiError(error); }
}
export async function handoverDownload(request: Request) {
  try {
    const { user } = await requireSession(request.headers);
    const tokens = new URL(request.url).searchParams.getAll("token");
    const file = await getHandoverService().download(user, tokens.length === 1 ? tokens[0] : "");
    return artworkFileResponse(file, true);
  } catch (error) { return workspaceApiError(error); }
}
