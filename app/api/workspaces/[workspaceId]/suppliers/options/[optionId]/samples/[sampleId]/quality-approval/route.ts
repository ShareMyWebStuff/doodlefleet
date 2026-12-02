import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { supplierApiError } from "@/lib/suppliers/http";
import { getSupplierService } from "@/lib/suppliers/runtime";

type Context = { params: Promise<{ workspaceId: string; optionId: string; sampleId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, optionId, sampleId } = await context.params;
    return artworkJson(await getSupplierService().requestQualityApproval(user, workspaceId, optionId, sampleId, await readJson(request)), 201);
  } catch (error) { return supplierApiError(error); }
}
