import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { supplierOrderApiError } from "@/lib/supplier-orders/http";
import { getSupplierOrderService } from "@/lib/supplier-orders/runtime";
type Context = { params: Promise<{ workspaceId: string; orderId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, orderId } = await context.params; return artworkJson(await getSupplierOrderService().review(user, workspaceId, orderId)); }
  catch (error) { return supplierOrderApiError(error); }
}
