import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { digitalFilePackApiError } from "@/lib/digital-file-packs/http";
import { getDigitalOrderService } from "@/lib/digital-file-packs/runtime-delivery";
type Context = { params: Promise<{ workspaceId: string; orderId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, orderId } = await context.params; return artworkJson(await getDigitalOrderService().get(user, workspaceId, orderId)); }
  catch (error) { return digitalFilePackApiError(error); }
}
