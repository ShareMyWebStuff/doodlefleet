import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { supplierConnectionApiError } from "@/lib/supplier-connections/http";
import { getSupplierConnectionService } from "@/lib/supplier-connections/runtime";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string; shopId: string }> }) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, shopId } = await context.params;
    return artworkJson(await getSupplierConnectionService().release(user, workspaceId, shopId));
  } catch (error) { return supplierConnectionApiError(error); }
}
