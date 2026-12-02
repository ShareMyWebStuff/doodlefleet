import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { productApiError } from "@/lib/products/http";
import { getProductService } from "@/lib/products/runtime";

type Context = { params: Promise<{ workspaceId: string; productId: string; variantId: string }> };
export async function PATCH(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, productId, variantId } = await context.params; return artworkJson(await getProductService().setVariantStatus(user, workspaceId, productId, variantId, await readJson(request))); }
  catch (error) { return productApiError(error); }
}
