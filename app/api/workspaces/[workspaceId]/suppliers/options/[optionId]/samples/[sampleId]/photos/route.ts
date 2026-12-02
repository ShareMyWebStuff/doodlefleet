import { requireSession } from "@/lib/auth/session";
import { requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { supplierApiError, supplierPhotoForm } from "@/lib/suppliers/http";
import { SUPPLIER_PHOTO_MAX_BYTES } from "@/lib/suppliers/photos";
import { getSupplierPhotoService } from "@/lib/suppliers/runtime";

type Context = { params: Promise<{ workspaceId: string; optionId: string; sampleId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, optionId, sampleId } = await context.params;
    const service = getSupplierPhotoService(); await service.authorizeUpload(user, workspaceId, optionId, sampleId);
    return artworkJson(await service.upload(user, workspaceId, optionId, sampleId, await supplierPhotoForm(request, SUPPLIER_PHOTO_MAX_BYTES)), 201);
  } catch (error) { return supplierApiError(error); }
}
