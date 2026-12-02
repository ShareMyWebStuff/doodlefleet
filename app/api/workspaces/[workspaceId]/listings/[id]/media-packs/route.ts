import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getMediaPackService } from "@/lib/media-packs/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
type Context = { params: Promise<{ workspaceId: string; id: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, id } = await context.params; const query = new URL(request.url).searchParams;
    if (["shopId", "channel", "version"].some((field) => query.getAll(field).length !== 1)) throw new WorkspaceAccessError(400, "Provide one exact shop, channel and approved version.");
    const version = query.get("version"); if (!version || !/^[1-9]\d{0,5}$/u.test(version)) throw new WorkspaceAccessError(400, "Provide the exact approved media pack version.");
    return artworkJson(await getMediaPackService().lookup(user, workspaceId, id, { shopId: query.get("shopId"), channel: query.get("channel"), version: Number(version) }));
  } catch (error) { return artworkApiError(error); }
}
