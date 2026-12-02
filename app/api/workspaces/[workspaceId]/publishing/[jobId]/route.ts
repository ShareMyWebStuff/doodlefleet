import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsyPublishingApiError } from "@/lib/etsy-publishing/http";
import { getEtsyPublishingService } from "@/lib/etsy-publishing/runtime";

type Context = { params: Promise<{ workspaceId: string; jobId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, jobId } = await context.params; return artworkJson(await getEtsyPublishingService().get(user, workspaceId, jobId)); }
  catch (error) { return etsyPublishingApiError(error); }
}
