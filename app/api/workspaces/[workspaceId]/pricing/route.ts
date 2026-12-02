import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { pricingApiError, pricingQuery } from "@/lib/pricing/http";
import { getPricingService } from "@/lib/pricing/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId } = await context.params;
    return artworkJson(await getPricingService().list(user, workspaceId, { q: pricingQuery(new URL(request.url), "q") }));
  } catch (error) { return pricingApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    return artworkJson(await getPricingService().create(user, workspaceId, await readJson(request)), 201);
  } catch (error) { return pricingApiError(error); }
}
