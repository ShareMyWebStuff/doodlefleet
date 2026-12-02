import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { supplierApiError } from "@/lib/suppliers/http";
import { getSupplierService } from "@/lib/suppliers/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

type Context = { params: Promise<{ workspaceId: string; productId: string; variantId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, productId, variantId } = await context.params; const query = new URL(request.url).searchParams; if (query.getAll("market").length > 1) throw new WorkspaceAccessError(400, "Choose one destination market."); return artworkJson(await getSupplierService().getVariantMapping(user, workspaceId, productId, variantId, { market: query.get("market") ?? "GB" })); }
  catch (error) { return supplierApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, productId, variantId } = await context.params; return artworkJson(await getSupplierService().mapVariant(user, workspaceId, productId, variantId, await readJson(request))); }
  catch (error) { return supplierApiError(error); }
}
