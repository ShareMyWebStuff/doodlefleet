import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getArtworkService } from "@/lib/artwork/runtime";

type Context = { params: Promise<{ workspaceId: string; artworkId: string; versionId: string }> };
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, artworkId, versionId } = await context.params;
    return artworkJson(await getArtworkService().saveRights(user, workspaceId, artworkId, versionId, await readJson(request, 32_768)));
  } catch (error) { return artworkApiError(error); }
}
