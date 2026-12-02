import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { etsyPublishingApiError } from "@/lib/etsy-publishing/http";
import { getEtsyPublishingService } from "@/lib/etsy-publishing/runtime";

type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, listingId } = await context.params; return artworkJson(await getEtsyPublishingService().review(user, workspaceId, listingId)); }
  catch (error) { return etsyPublishingApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, listingId } = await context.params; return artworkJson(await getEtsyPublishingService().enqueue(user, workspaceId, listingId, await readJson(request, 65_536))); }
  catch (error) { return etsyPublishingApiError(error); }
}
