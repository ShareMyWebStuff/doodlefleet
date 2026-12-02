import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { supplierApiError } from "@/lib/suppliers/http";
import { getSupplierService } from "@/lib/suppliers/runtime";

type Context = { params: Promise<{ workspaceId: string; optionId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, optionId } = await context.params;
    return artworkJson(await getSupplierService().getOption(user, workspaceId, optionId));
  } catch (error) { return supplierApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, optionId } = await context.params;
    return artworkJson(await getSupplierService().withdrawOption(user, workspaceId, optionId, await readJson(request)));
  } catch (error) { return supplierApiError(error); }
}
