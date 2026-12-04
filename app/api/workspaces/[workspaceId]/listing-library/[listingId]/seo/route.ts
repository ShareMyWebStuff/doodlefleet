import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { seoReviewApiError } from "@/lib/seo-review/http";
import { getSeoReviewService } from "@/lib/seo-review/runtime";
type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, listingId } = await context.params; return artworkJson(await getSeoReviewService().get(user, workspaceId, listingId)); }
  catch (error) { return seoReviewApiError(error); }
}
