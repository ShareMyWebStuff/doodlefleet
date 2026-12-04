import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getProductFeedService } from "@/lib/product-feeds/runtime";
import { productFeedApiError } from "@/lib/product-feeds/http";

type Context = { params: Promise<{ workspaceId: string; shopId: string; destination: string; deliveryId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, shopId, destination, deliveryId } = await context.params;
    return artworkJson(await getProductFeedService().confirmManual(user, workspaceId, shopId, destination, deliveryId, await readJson(request, 65_536)));
  } catch (error) { return productFeedApiError(error); }
}
