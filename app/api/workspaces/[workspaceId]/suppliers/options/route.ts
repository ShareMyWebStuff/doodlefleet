import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { supplierApiError } from "@/lib/suppliers/http";
import { getSupplierService } from "@/lib/suppliers/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId } = await context.params;
    return artworkJson(await getSupplierService().listOptions(user, workspaceId));
  } catch (error) { return supplierApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    return artworkJson(await getSupplierService().createOption(user, workspaceId, await readJson(request)), 201);
  } catch (error) { return supplierApiError(error); }
}
