import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getRenderJobService } from "@/lib/render-jobs/runtime";
import { jsonObject } from "@/lib/workspaces/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

type Context = { params: Promise<{ workspaceId: string; jobId: string; itemId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request);
    const { workspaceId, jobId, itemId } = await context.params;
    if (Object.keys(jsonObject(await readJson(request))).length) throw new WorkspaceAccessError(400, "Retry only the failed job item named in this request.");
    return artworkJson(await getRenderJobService().retry(user, workspaceId, jobId, itemId));
  } catch (error) { return artworkApiError(error); }
}
