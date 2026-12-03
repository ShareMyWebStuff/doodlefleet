import { orderWorkflowPost } from "@/lib/order-workflow-http";
import { getOrderRefundService } from "@/lib/order-refunds/runtime";
type Context = { params: Promise<{ workspaceId: string; orderId: string; revisionId: string; }> };
export async function POST(request: Request, context: Context) {
  return orderWorkflowPost(request, context, (user, p, input) => getOrderRefundService().authorizeReview(user, p.workspaceId, p.orderId, p.revisionId, input));
}

