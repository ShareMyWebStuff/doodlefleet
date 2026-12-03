import { orderWorkflowGet, orderWorkflowPost } from "@/lib/order-workflow-http";
import { getOrderCancellationService } from "@/lib/order-cancellations/runtime";
type Context = { params: Promise<{ workspaceId: string; orderId: string; }> };
export async function GET(request: Request, context: Context) {
  return orderWorkflowGet(request, context, (user, p) => getOrderCancellationService().detail(user, p.workspaceId, p.orderId));
}
export async function POST(request: Request, context: Context) {
  return orderWorkflowPost(request, context, (user, p, input) => getOrderCancellationService().record(user, p.workspaceId, p.orderId, input));
}

