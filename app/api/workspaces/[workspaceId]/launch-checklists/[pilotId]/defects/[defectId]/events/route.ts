import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { launchApiError } from "@/lib/launch-checklists/http";
import { getLaunchChecklistService } from "@/lib/launch-checklists/runtime";
type Context = { params: Promise<{ workspaceId: string; pilotId: string; defectId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, pilotId, defectId } = await context.params;
    return artworkJson(await getLaunchChecklistService().defectEvent(user, workspaceId, pilotId, defectId, await readJson(request, 65_536)));
  } catch (error) { return launchApiError(error); }
}
