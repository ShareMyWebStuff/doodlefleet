import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getMediaAssetService } from "@/lib/media-packs/runtime";
import { artworkFields } from "@/lib/artwork/policy";
type Context = { params: Promise<{ workspaceId: string; packId: string; assetId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, packId, assetId } = await context.params; artworkFields(await readJson(request), []); return artworkJson(await getMediaAssetService().completeUpload(user, workspaceId, packId, { assetId })); } catch (error) { return artworkApiError(error); }
}
