import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { supplierOrderApiError } from "@/lib/supplier-orders/http";
import { getSupplierOrderService } from "@/lib/supplier-orders/runtime";
import { artworkFields } from "@/lib/artwork/policy";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string; grantId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, shopId, grantId } = await context.params; const input = artworkFields(await readJson(request, 16_384), ["reason", "requestKey"]); return artworkJson(await getSupplierOrderService().revoke(user, workspaceId, shopId, { ...input, grantId })); }
  catch (error) { return supplierOrderApiError(error); }
}
