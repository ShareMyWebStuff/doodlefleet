import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { digitalFilePackApiError } from "@/lib/digital-file-packs/http";
import { getDigitalOrderService } from "@/lib/digital-file-packs/runtime-delivery";
type Context = { params: Promise<{ workspaceId: string; orderId: string; lineId: string; itemId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, orderId, lineId, itemId } = await context.params; const file = await getDigitalOrderService().download(user, workspaceId, orderId, lineId, itemId); return artworkFileResponse(file, new URL(request.url).searchParams.get("download") === "1"); }
  catch (error) { return digitalFilePackApiError(error); }
}
