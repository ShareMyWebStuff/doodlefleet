import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getPerformanceReviewService } from "@/lib/performance-reviews/runtime";
import { performanceReviewApiError } from "@/lib/performance-reviews/http";
type Context = { params: Promise<{ workspaceId: string; reviewId: string; version: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers), { workspaceId, reviewId, version } = await context.params;
    return artworkJson(await getPerformanceReviewService().version(user, workspaceId, reviewId, Number(version)));
  } catch (error) { return performanceReviewApiError(error); }
}
