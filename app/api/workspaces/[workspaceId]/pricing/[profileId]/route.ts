import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { pricingApiError } from "@/lib/pricing/http";
import { getPricingService } from "@/lib/pricing/runtime";

type Context = { params: Promise<{ workspaceId: string; profileId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, profileId } = await context.params;
    return artworkJson(await getPricingService().get(user, workspaceId, profileId));
  } catch (error) { return pricingApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, profileId } = await context.params;
    return artworkJson(await getPricingService().save(user, workspaceId, profileId, await readJson(request)));
  } catch (error) { return pricingApiError(error); }
}
