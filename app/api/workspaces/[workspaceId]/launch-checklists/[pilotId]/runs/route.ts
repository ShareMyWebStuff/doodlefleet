import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { pilotRunApiError } from "@/lib/pilot-runs/http";
import { getPilotRunService } from "@/lib/pilot-runs/runtime";

type Context = { params: Promise<{ workspaceId: string; pilotId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, pilotId } = await context.params;
    return artworkJson(await getPilotRunService().list(user, workspaceId, pilotId));
  } catch (error) { return pilotRunApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, pilotId } = await context.params;
    return artworkJson(await getPilotRunService().create(user, workspaceId, pilotId, await readJson(request, 16_384)));
  } catch (error) { return pilotRunApiError(error); }
}
