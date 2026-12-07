import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getEtsyLifecycleService } from "@/lib/etsy-lifecycle/runtime";
import { etsyLifecycleApiError } from "@/lib/etsy-lifecycle/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string; externalListingId: string }> };
export async function GET(request: Request, { params }: Context) {
  try { const { user } = await requireSession(request.headers), { workspaceId, shopId, externalListingId } = await params; return privateJson(await getEtsyLifecycleService().get(user, workspaceId, shopId, externalListingId)); }
  catch (error) { return etsyLifecycleApiError(error); }
}
export async function POST(request: Request, { params }: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, shopId, externalListingId } = await params; return privateJson({ job: await getEtsyLifecycleService().preview(user, workspaceId, shopId, externalListingId, await readJson(request)) }); }
  catch (error) { return etsyLifecycleApiError(error); }
}
