import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { launchApiError } from "@/lib/launch-checklists/http";
import { getLaunchChecklistService } from "@/lib/launch-checklists/runtime";
type Context = { params: Promise<{ workspaceId: string; pilotId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, pilotId } = await context.params;
    return artworkJson(await getLaunchChecklistService().eligibility(user, workspaceId, pilotId));
  } catch (error) { return launchApiError(error); }
}
