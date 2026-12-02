import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { pricingApiError, pricingQuery } from "@/lib/pricing/http";
import { getPricingService } from "@/lib/pricing/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId } = await context.params;
    const url = new URL(request.url);
    return artworkJson(await getPricingService().costSource(user, workspaceId, { variantId: pricingQuery(url, "variantId"), market: pricingQuery(url, "market"), currency: pricingQuery(url, "currency", "GBP") }));
  } catch (error) { return pricingApiError(error); }
}
