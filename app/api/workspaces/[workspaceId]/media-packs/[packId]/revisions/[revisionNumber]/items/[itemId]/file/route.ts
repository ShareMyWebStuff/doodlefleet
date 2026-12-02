import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkFileResponse } from "@/lib/artwork/http";
import { getMediaPackService } from "@/lib/media-packs/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
type Context = { params: Promise<{ workspaceId: string; packId: string; revisionNumber: string; itemId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, packId, revisionNumber, itemId } = await context.params;
    if (!/^[1-9]\d{0,5}$/u.test(revisionNumber)) throw new WorkspaceAccessError(400, "Choose an exact saved media pack version.");
    return artworkFileResponse(await getMediaPackService().download(user, workspaceId, packId, { revision: Number(revisionNumber), itemId }), new URL(request.url).searchParams.get("download") === "1");
  } catch (error) { return artworkApiError(error); }
}
