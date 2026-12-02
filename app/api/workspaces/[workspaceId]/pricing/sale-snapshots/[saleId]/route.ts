import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { pricingApiError } from "@/lib/pricing/http";
import { getPricingService } from "@/lib/pricing/runtime";

type Context = { params: Promise<{ workspaceId: string; saleId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, saleId } = await context.params;
    return artworkJson(await getPricingService().getSaleSnapshot(user, workspaceId, saleId));
  } catch (error) { return pricingApiError(error); }
}
