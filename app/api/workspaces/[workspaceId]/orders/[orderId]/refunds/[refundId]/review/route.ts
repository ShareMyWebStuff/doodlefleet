import { orderWorkflowPost } from "@/lib/order-workflow-http";
import { getOrderRefundService } from "@/lib/order-refunds/runtime";
type Context = { params: Promise<{ workspaceId: string; orderId: string; refundId: string; }> };
export async function POST(request: Request, context: Context) {
  return orderWorkflowPost(request, context, (user, p, input) => getOrderRefundService().requestReview(user, p.workspaceId, p.orderId, p.refundId, input));
}

