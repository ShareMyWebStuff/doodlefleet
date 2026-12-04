import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getEbayPilotService } from "@/lib/ebay-pilot/runtime";
import { ebayPilotApiError } from "@/lib/ebay-pilot/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, shopId } = await context.params; return artworkJson(await getEbayPilotService().rollout(user, workspaceId, shopId)); } catch (error) { return ebayPilotApiError(error); }
}
