import { requireSession } from "@/lib/auth/session";
import { getProductFeedService } from "@/lib/product-feeds/runtime";
import { productFeedApiError } from "@/lib/product-feeds/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string; destination: string; deliveryId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, shopId, destination, deliveryId } = await context.params;
    const file = await getProductFeedService().download(user, workspaceId, shopId, destination, deliveryId);
    return new Response(new Uint8Array(file.bytes), { headers: { "content-type": file.contentType, "content-disposition": 'attachment; filename="product-feed.tsv"', "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } });
  } catch (error) { return productFeedApiError(error); }
}
