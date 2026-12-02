import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getMediaAssetService } from "@/lib/media-packs/runtime";

type Context = { params: Promise<{ workspaceId: string; packId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, packId } = await context.params; return artworkJson(await getMediaAssetService().list(user, workspaceId, packId)); } catch (error) { return artworkApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, packId } = await context.params; return artworkJson(await getMediaAssetService().beginUpload(user, workspaceId, packId, await readJson(request))); } catch (error) { return artworkApiError(error); }
}
