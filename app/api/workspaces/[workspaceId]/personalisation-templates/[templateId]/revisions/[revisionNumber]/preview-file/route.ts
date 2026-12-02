import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkFileResponse } from "@/lib/artwork/http";
import { getPersonalisationService } from "@/lib/personalisation/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
type Context = { params: Promise<{ workspaceId: string; templateId: string; revisionNumber: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, templateId, revisionNumber } = await context.params;
    if (!/^[1-9]\d{0,5}$/u.test(revisionNumber)) throw new WorkspaceAccessError(400, "Choose an exact personalisation design revision.");
    return artworkFileResponse(await getPersonalisationService().previewFile(user, workspaceId, templateId, { revision: Number(revisionNumber) }), false);
  } catch (error) { return artworkApiError(error); }
}
