import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { pilotRunApiError } from "@/lib/pilot-runs/http";
import { getPilotRunService } from "@/lib/pilot-runs/runtime";

type Context = { params: Promise<{ workspaceId: string; pilotId: string; runId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, pilotId, runId } = await context.params;
    return artworkJson(await getPilotRunService().get(user, workspaceId, pilotId, runId));
  } catch (error) { return pilotRunApiError(error); }
}
