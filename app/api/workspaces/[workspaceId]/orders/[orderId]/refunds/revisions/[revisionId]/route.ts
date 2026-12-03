import { orderWorkflowGet } from "@/lib/order-workflow-http";
import { getOrderRefundService } from "@/lib/order-refunds/runtime";
type Context = { params: Promise<{ workspaceId: string; orderId: string; revisionId: string }> };
export async function GET(request: Request, context: Context) {
  return orderWorkflowGet(request, context, (user, p) => getOrderRefundService().review(user, p.workspaceId, p.orderId, p.revisionId));
}
