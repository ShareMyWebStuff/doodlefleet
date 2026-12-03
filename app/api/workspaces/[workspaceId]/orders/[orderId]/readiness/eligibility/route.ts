import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { orderReadinessApiError } from "@/lib/order-readiness/http";
import { getOrderReadinessService } from "@/lib/order-readiness/runtime";
type Context = { params: Promise<{ workspaceId: string; orderId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, orderId } = await context.params;
    return artworkJson(await getOrderReadinessService().releaseEligibility(user, workspaceId, orderId));
  } catch (error) { return orderReadinessApiError(error); }
}
