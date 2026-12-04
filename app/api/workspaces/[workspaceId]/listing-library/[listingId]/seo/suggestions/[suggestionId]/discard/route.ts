import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { seoReviewApiError } from "@/lib/seo-review/http";
import { getSeoReviewService } from "@/lib/seo-review/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; listingId: string; suggestionId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, listingId, suggestionId } = await context.params; return artworkJson(await getSeoReviewService().discard(user, workspaceId, listingId, suggestionId, await readJson(request, 65536))); }
  catch (error) { return seoReviewApiError(error); }
}
