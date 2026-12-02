import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { productApiError } from "@/lib/products/http";
import { ProductValidationError } from "@/lib/products/policy";
import { getProductService } from "@/lib/products/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId } = await context.params;
    const query = new URL(request.url).searchParams;
    for (const field of ["q", "sku", "page"]) if (query.getAll(field).length > 1) throw new ProductValidationError(field, `Provide ${field} only once.`);
    return artworkJson(await getProductService().listProducts(user, workspaceId, { q: query.get("q") ?? undefined, sku: query.get("sku") ?? undefined, page: query.get("page") ?? undefined }));
  } catch (error) { return productApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    return artworkJson(await getProductService().createProduct(user, workspaceId, await readJson(request)), 201);
  } catch (error) { return productApiError(error); }
}
