import { orderWorkflowPost } from "@/lib/order-workflow-http";
import { getOrderRefundService } from "@/lib/order-refunds/runtime";
type Context = { params: Promise<{ workspaceId: string; orderId: string; }> };
export async function POST(request: Request, context: Context) {
  return orderWorkflowPost(request, context, (user, p, input) => getOrderRefundService().reconcileObservation(user, p.workspaceId, p.orderId, input));
}

