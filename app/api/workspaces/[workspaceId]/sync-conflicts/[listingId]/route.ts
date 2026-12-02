import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsySyncApiError } from "@/lib/etsy-sync/http";
import { getEtsySyncService } from "@/lib/etsy-sync/runtime";
type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, listingId } = await context.params; return artworkJson(await getEtsySyncService().get(user, workspaceId, listingId)); }
  catch (error) { return etsySyncApiError(error); }
}
