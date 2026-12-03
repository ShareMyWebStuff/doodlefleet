import { orderWorkflowGet, orderWorkflowPost } from "@/lib/order-workflow-http";
import { getOrderRefundService } from "@/lib/order-refunds/runtime";
type Context = { params: Promise<{ workspaceId: string; orderId: string; }> };
export async function GET(request: Request, context: Context) {
  return orderWorkflowGet(request, context, (user, p) => getOrderRefundService().detail(user, p.workspaceId, p.orderId));
}
export async function POST(request: Request, context: Context) {
  return orderWorkflowPost(request, context, (user, p, input) => getOrderRefundService().save(user, p.workspaceId, p.orderId, input));
}

