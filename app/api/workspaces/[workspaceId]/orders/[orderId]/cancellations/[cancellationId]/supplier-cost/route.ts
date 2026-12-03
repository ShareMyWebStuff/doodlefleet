import { orderWorkflowPost } from "@/lib/order-workflow-http";
import { getOrderCancellationService } from "@/lib/order-cancellations/runtime";
type Context = { params: Promise<{ workspaceId: string; orderId: string; cancellationId: string; }> };
export async function POST(request: Request, context: Context) {
  return orderWorkflowPost(request, context, (user, p, input) => getOrderCancellationService().attestSupplierCost(user, p.workspaceId, p.orderId, p.cancellationId, input));
}

