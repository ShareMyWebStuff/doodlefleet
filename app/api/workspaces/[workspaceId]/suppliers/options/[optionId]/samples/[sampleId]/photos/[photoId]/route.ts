import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { supplierApiError } from "@/lib/suppliers/http";
import { getSupplierPhotoService } from "@/lib/suppliers/runtime";

type Context = { params: Promise<{ workspaceId: string; optionId: string; sampleId: string; photoId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, optionId, sampleId, photoId } = await context.params; return artworkFileResponse(await getSupplierPhotoService().download(user, workspaceId, optionId, sampleId, photoId), new URL(request.url).searchParams.get("download") === "1"); }
  catch (error) { return supplierApiError(error); }
}
