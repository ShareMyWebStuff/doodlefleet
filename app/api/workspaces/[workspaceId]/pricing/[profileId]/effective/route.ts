import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { pricingApiError, pricingQuery } from "@/lib/pricing/http";
import { getPricingService } from "@/lib/pricing/runtime";

type Context = { params: Promise<{ workspaceId: string; profileId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, profileId } = await context.params;
    const url = new URL(request.url);
    return artworkJson(await getPricingService().effectiveForPurchase(user, workspaceId, profileId, { purchaseAt: pricingQuery(url, "purchaseAt") }));
  } catch (error) { return pricingApiError(error); }
}
