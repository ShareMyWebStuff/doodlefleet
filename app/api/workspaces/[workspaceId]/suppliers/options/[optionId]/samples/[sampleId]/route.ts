import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { supplierApiError } from "@/lib/suppliers/http";
import { getSupplierService } from "@/lib/suppliers/runtime";

type Context = { params: Promise<{ workspaceId: string; optionId: string; sampleId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, optionId, sampleId } = await context.params;
    return artworkJson(await getSupplierService().getSample(user, workspaceId, optionId, sampleId));
  } catch (error) { return supplierApiError(error); }
}
