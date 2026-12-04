import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getEbayPilotService } from "@/lib/ebay-pilot/runtime";
import { ebayPilotApiError } from "@/lib/ebay-pilot/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string; previewId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, shopId, previewId } = await context.params; return artworkJson(await getEbayPilotService().checkRemote(user, workspaceId, shopId, previewId, await readJson(request, 8192))); } catch (error) { return ebayPilotApiError(error); }
}
