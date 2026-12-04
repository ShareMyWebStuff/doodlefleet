import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getPerformanceReviewService } from "@/lib/performance-reviews/runtime";
import { performanceReviewApiError } from "@/lib/performance-reviews/http";
type Context = { params: Promise<{ workspaceId: string; reviewId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, reviewId } = await context.params;
    const input = await readJson(request, 131_072); return artworkJson(await getPerformanceReviewService().refresh(user, workspaceId, reviewId, input));
  } catch (error) { return performanceReviewApiError(error); }
}
