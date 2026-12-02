import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { supplierApiError } from "@/lib/suppliers/http";
import { getSupplierService } from "@/lib/suppliers/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

type Context = { params: Promise<{ workspaceId: string; productId: string; variantId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, productId, variantId } = await context.params; const query = new URL(request.url).searchParams;
    for (const key of ["market", "optionId", "printApprovalId"]) if (query.getAll(key).length > 1) throw new WorkspaceAccessError(400, `Provide ${key} only once.`);
    if (query.has("optionId") !== query.has("printApprovalId")) throw new WorkspaceAccessError(400, "Choose both a supplier option and an approved print.");
    return artworkJson(await getSupplierService().productionEligibility(user, workspaceId, productId, variantId, { market: query.get("market") ?? "GB", ...(query.has("optionId") ? { candidate: { optionId: query.get("optionId")!, printApprovalId: query.get("printApprovalId")! } } : {}) }));
  } catch (error) { return supplierApiError(error); }
}
