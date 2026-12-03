import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { supplierOrderApiError } from "@/lib/supplier-orders/http";
import { getSupplierOrderService } from "@/lib/supplier-orders/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, shopId } = await context.params; return artworkJson(await getSupplierOrderService().grant(user, workspaceId, shopId, await readJson(request, 16_384))); }
  catch (error) { return supplierOrderApiError(error); }
}
