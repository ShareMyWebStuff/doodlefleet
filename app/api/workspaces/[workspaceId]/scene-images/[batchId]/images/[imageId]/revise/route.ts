import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getSceneService } from "@/lib/scenes/runtime";

type Context = { params: Promise<{ workspaceId: string; batchId: string; imageId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, batchId, imageId } = await context.params; return artworkJson(await getSceneService().revise(user, workspaceId, batchId, imageId, await readJson(request, 16_384))); }
  catch (error) { return artworkApiError(error); }
}
