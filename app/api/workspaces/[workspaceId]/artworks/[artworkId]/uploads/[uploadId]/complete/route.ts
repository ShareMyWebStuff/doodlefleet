import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getArtworkService } from "@/lib/artwork/runtime";
import { jsonObject } from "@/lib/workspaces/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

type Context = { params: Promise<{ workspaceId: string; artworkId: string; uploadId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, artworkId, uploadId } = await context.params;
    const input = jsonObject(await readJson(request));
    if (Object.keys(input).length) throw new WorkspaceAccessError(400, "Completion uses only the file already stored for this upload.");
    return artworkJson(await getArtworkService().completeUpload(user, workspaceId, artworkId, { uploadId }));
  } catch (error) { return artworkApiError(error); }
}
