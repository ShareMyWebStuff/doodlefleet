import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getStorefrontPilotService } from "@/lib/storefront-pilot/runtime";
import { storefrontPilotApiError } from "@/lib/storefront-pilot/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, shopId } = await context.params; return artworkJson(await getStorefrontPilotService().get(user, workspaceId, shopId)); } catch (error) { return storefrontPilotApiError(error); }
}
export async function PUT(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, shopId } = await context.params; return artworkJson(await getStorefrontPilotService().saveScope(user, workspaceId, shopId, await readJson(request, 65_536))); } catch (error) { return storefrontPilotApiError(error); }
}
