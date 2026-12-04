import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { digitalFilePackApiError } from "@/lib/digital-file-packs/http";
import { getDigitalOrderService } from "@/lib/digital-file-packs/runtime-delivery";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; orderId: string; lineId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, orderId, lineId } = await context.params; return artworkJson(await getDigitalOrderService().recordHandoff(user, workspaceId, orderId, lineId, await readJson(request, 16384))); }
  catch (error) { return digitalFilePackApiError(error); }
}
