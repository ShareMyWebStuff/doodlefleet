import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkFileResponse } from "@/lib/artwork/http";
import { getSceneService } from "@/lib/scenes/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
type Context = { params: Promise<{ workspaceId: string; batchId: string; imageId: string; revisionNumber: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, batchId, imageId, revisionNumber } = await context.params;
    if (!/^[1-9]\d{0,5}$/u.test(revisionNumber)) throw new WorkspaceAccessError(400, "Choose an exact saved scene revision.");
    const file = await getSceneService().download(user, workspaceId, batchId, imageId, Number(revisionNumber));
    return artworkFileResponse(file, new URL(request.url).searchParams.get("download") === "1");
  } catch (error) { return artworkApiError(error); }
}
