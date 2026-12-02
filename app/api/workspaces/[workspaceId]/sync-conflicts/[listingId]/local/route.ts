import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { etsySyncApiError } from "@/lib/etsy-sync/http";
import { getEtsySyncService } from "@/lib/etsy-sync/runtime";
type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, listingId } = await context.params; return artworkJson(await getEtsySyncService().saveLocal(user, workspaceId, listingId, await readJson(request, 2_097_152))); }
  catch (error) { return etsySyncApiError(error); }
}
