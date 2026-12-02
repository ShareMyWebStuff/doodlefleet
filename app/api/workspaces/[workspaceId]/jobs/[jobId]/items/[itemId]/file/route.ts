import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkFileResponse } from "@/lib/artwork/http";
import { getRenderJobService } from "@/lib/render-jobs/runtime";

type Context = { params: Promise<{ workspaceId: string; jobId: string; itemId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, jobId, itemId } = await context.params;
    const file = await getRenderJobService().download(user, workspaceId, jobId, itemId);
    return artworkFileResponse(file, new URL(request.url).searchParams.get("download") === "1");
  } catch (error) { return artworkApiError(error); }
}
