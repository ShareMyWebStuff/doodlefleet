import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsyPublishingApiError } from "@/lib/etsy-publishing/http";
import { getEtsyPublishingService } from "@/lib/etsy-publishing/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; return artworkJson(await getEtsyPublishingService().list(user, workspaceId)); }
  catch (error) { return etsyPublishingApiError(error); }
}
