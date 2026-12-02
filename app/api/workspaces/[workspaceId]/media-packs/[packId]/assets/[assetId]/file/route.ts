import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkFileResponse } from "@/lib/artwork/http";
import { getMediaAssetService } from "@/lib/media-packs/runtime";
type Context = { params: Promise<{ workspaceId: string; packId: string; assetId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, packId, assetId } = await context.params; return artworkFileResponse(await getMediaAssetService().download(user, workspaceId, packId, assetId), new URL(request.url).searchParams.get("download") === "1"); } catch (error) { return artworkApiError(error); }
}
