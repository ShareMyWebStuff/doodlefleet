import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { orderReadinessApiError } from "@/lib/order-readiness/http";
import { getOrderReadinessService } from "@/lib/order-readiness/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; orderId: string; lineId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, orderId, lineId } = await context.params;
    return artworkJson(await getOrderReadinessService().recordProof(user, workspaceId, orderId, lineId, await readJson(request, 65_536)));
  } catch (error) { return orderReadinessApiError(error); }
}
