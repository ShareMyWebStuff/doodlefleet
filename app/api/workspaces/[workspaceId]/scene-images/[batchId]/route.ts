import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getSceneService } from "@/lib/scenes/runtime";
type Context = { params: Promise<{ workspaceId: string; batchId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, batchId } = await context.params; return artworkJson(await getSceneService().get(user, workspaceId, batchId)); }
  catch (error) { return artworkApiError(error); }
}
