import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsySyncApiError } from "@/lib/etsy-sync/http";
import { getEtsySyncService } from "@/lib/etsy-sync/runtime";
type Context = { params: Promise<{ workspaceId: string; jobId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, jobId } = await context.params; return artworkJson(await getEtsySyncService().job(user, workspaceId, jobId)); }
  catch (error) { return etsySyncApiError(error); }
}
