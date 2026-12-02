import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getSceneService } from "@/lib/scenes/runtime";
import { artworkFields } from "@/lib/artwork/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
type Context = { params: Promise<{ workspaceId: string; batchId: string; imageId: string; revisionNumber: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request);
    const { workspaceId, batchId, imageId, revisionNumber } = await context.params;
    if (!/^[1-9]\d{0,5}$/u.test(revisionNumber)) throw new WorkspaceAccessError(400, "Choose an exact saved scene revision.");
    const input = artworkFields(await readJson(request), ["outputChecksum","decision","reason","inspectedOutput"]);
    return artworkJson(await getSceneService().decide(user, workspaceId, batchId, imageId, { ...input, revision: Number(revisionNumber) }));
  } catch (error) { return artworkApiError(error); }
}
