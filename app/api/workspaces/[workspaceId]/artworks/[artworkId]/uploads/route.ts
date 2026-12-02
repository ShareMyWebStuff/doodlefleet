import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getArtworkService } from "@/lib/artwork/runtime";
import { jsonObject } from "@/lib/workspaces/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

type Context = { params: Promise<{ workspaceId: string; artworkId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, artworkId } = await context.params;
    const input = jsonObject(await readJson(request));
    if (input.artworkId !== undefined && input.artworkId !== artworkId) throw new WorkspaceAccessError(400, "The artwork on the form must match the upload destination.");
    return artworkJson(await getArtworkService().beginUpload(user, workspaceId, { ...input, artworkId }), 201);
  } catch (error) { return artworkApiError(error); }
}
