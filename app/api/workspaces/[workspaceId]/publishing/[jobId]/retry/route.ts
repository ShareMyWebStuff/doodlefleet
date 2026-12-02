import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { etsyPublishingApiError } from "@/lib/etsy-publishing/http";
import { getEtsyPublishingService } from "@/lib/etsy-publishing/runtime";

type Context = { params: Promise<{ workspaceId: string; jobId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, jobId } = await context.params; return artworkJson(await getEtsyPublishingService().retry(user, workspaceId, jobId, await readJson(request, 8192))); }
  catch (error) { return etsyPublishingApiError(error); }
}
