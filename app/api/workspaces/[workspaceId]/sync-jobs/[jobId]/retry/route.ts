import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { etsySyncApiError } from "@/lib/etsy-sync/http";
import { getEtsySyncService } from "@/lib/etsy-sync/runtime";
type Context = { params: Promise<{ workspaceId: string; jobId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, jobId } = await context.params; return artworkJson(await getEtsySyncService().retry(user, workspaceId, jobId, await readJson(request, 16_384))); }
  catch (error) { return etsySyncApiError(error); }
}
