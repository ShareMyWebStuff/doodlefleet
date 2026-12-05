import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getStorefrontPilotService } from "@/lib/storefront-pilot/runtime";
import { storefrontPilotApiError } from "@/lib/storefront-pilot/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, shopId } = await context.params; return artworkJson(await getStorefrontPilotService().connect(user, workspaceId, shopId, await readJson(request, 16_384))); } catch (error) { return storefrontPilotApiError(error); }
}
export async function DELETE(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, shopId } = await context.params; return artworkJson(await getStorefrontPilotService().disconnect(user, workspaceId, shopId, await readJson(request, 8192))); } catch (error) { return storefrontPilotApiError(error); }
}
