import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { supplierOrderApiError } from "@/lib/supplier-orders/http";
import { getSupplierOrderService } from "@/lib/supplier-orders/runtime";
type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, shopId } = await context.params; return artworkJson(await getSupplierOrderService().grants(user, workspaceId, shopId)); }
  catch (error) { return supplierOrderApiError(error); }
}
