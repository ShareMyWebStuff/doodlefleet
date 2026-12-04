import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getProductFeedService } from "@/lib/product-feeds/runtime";
import { productFeedApiError } from "@/lib/product-feeds/http";

type Context = { params: Promise<{ workspaceId: string; shopId: string; destination: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, shopId, destination } = await context.params;
    return artworkJson(await getProductFeedService().preview(user, workspaceId, shopId, destination));
  } catch (error) { return productFeedApiError(error); }
}
