import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkFileResponse } from "@/lib/artwork/http";
import { getArtworkService } from "@/lib/artwork/runtime";

type Context = { params: Promise<{ workspaceId: string; artworkId: string; versionId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, artworkId, versionId } = await context.params;
    const file = await getArtworkService().download(user, workspaceId, artworkId, versionId);
    return artworkFileResponse(file, new URL(request.url).searchParams.get("download") === "1");
  } catch (error) { return artworkApiError(error); }
}
