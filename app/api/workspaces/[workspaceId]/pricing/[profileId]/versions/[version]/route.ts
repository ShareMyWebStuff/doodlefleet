import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { pricingApiError } from "@/lib/pricing/http";
import { getPricingService } from "@/lib/pricing/runtime";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string; profileId: string; version: string }> }) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, profileId, version } = await context.params;
    return artworkJson(await getPricingService().getVersion(user, workspaceId, profileId, /^\d+$/u.test(version) ? Number(version) : NaN));
  } catch (error) { return pricingApiError(error); }
}
