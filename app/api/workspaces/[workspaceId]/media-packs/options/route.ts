import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getMediaPackService } from "@/lib/media-packs/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; const query = new URL(request.url).searchParams; return artworkJson(await getMediaPackService().options(user, workspaceId, { listingId: query.get("listingId") ?? undefined, sceneRevisionId: query.get("sceneRevisionId") ?? undefined })); } catch (error) { return artworkApiError(error); }
}
