import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getMediaPackService } from "@/lib/media-packs/runtime";

type Context = { params: Promise<{ workspaceId: string; packId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, packId } = await context.params; return artworkJson(await getMediaPackService().get(user, workspaceId, packId)); } catch (error) { return artworkApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, packId } = await context.params; return artworkJson(await getMediaPackService().save(user, workspaceId, packId, await readJson(request, 65_536))); } catch (error) { return artworkApiError(error); }
}
