import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getArtworkService } from "@/lib/artwork/runtime";

type Context = { params: Promise<{ workspaceId: string; artworkId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, artworkId } = await context.params;
    return artworkJson(await getArtworkService().get(user, workspaceId, artworkId));
  } catch (error) { return artworkApiError(error); }
}
