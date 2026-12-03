import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { pilotRunApiError } from "@/lib/pilot-runs/http";
import { getPilotRunService } from "@/lib/pilot-runs/runtime";

type Context = { params: Promise<{ workspaceId: string; pilotId: string; runId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, pilotId, runId } = await context.params;
    return artworkJson(await getPilotRunService().complete(user, workspaceId, pilotId, runId, await readJson(request, 16_384)));
  } catch (error) { return pilotRunApiError(error); }
}
