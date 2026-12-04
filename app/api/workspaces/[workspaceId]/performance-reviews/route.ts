import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getPerformanceReviewService } from "@/lib/performance-reviews/runtime";
import { performanceReviewApiError } from "@/lib/performance-reviews/http";
type Context = { params: Promise<{ workspaceId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    const input = await readJson(request, 131_072); return artworkJson(await getPerformanceReviewService().create(user, workspaceId, input));
  } catch (error) { return performanceReviewApiError(error); }
}
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers), { workspaceId } = await context.params;
    const query = new URL(request.url).searchParams;
    if (query.getAll("shopId").length > 1 || query.getAll("month").length > 1) return artworkJson({ error: "Choose one value for each review filter." }, 400);
    return artworkJson(await getPerformanceReviewService().list(user, workspaceId, { shopId: query.get("shopId") ?? undefined, month: query.get("month") ?? undefined }));
  } catch (error) { return performanceReviewApiError(error); }
}
