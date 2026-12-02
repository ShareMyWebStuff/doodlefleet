import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { executeSupplierConnectionCommand } from "@/lib/supplier-connections/commands";
import { supplierConnectionApiError } from "@/lib/supplier-connections/http";
import { getSupplierConnectionService } from "@/lib/supplier-connections/runtime";

type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, shopId } = await context.params;
    return artworkJson(await getSupplierConnectionService().get(user, workspaceId, shopId));
  } catch (error) { return supplierConnectionApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, shopId } = await context.params;
    return artworkJson(await executeSupplierConnectionCommand(user, workspaceId, shopId, await readJson(request)));
  } catch (error) { return supplierConnectionApiError(error); }
}
