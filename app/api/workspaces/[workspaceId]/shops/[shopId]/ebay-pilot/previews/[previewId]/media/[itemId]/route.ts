import { requireSession } from "@/lib/auth/session";
import { getEbayPilotService } from "@/lib/ebay-pilot/runtime";
import { ebayPilotApiError } from "@/lib/ebay-pilot/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string; previewId: string; itemId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, shopId, previewId, itemId } = await context.params;
    const file = await getEbayPilotService().downloadPreviewMedia(user, workspaceId, shopId, previewId, itemId);
    return new Response(new Uint8Array(file.bytes), { headers: { "Content-Type": file.contentType, "Content-Disposition": `inline; filename="${file.filename.replace(/[^a-zA-Z0-9._-]/g, "_")}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return ebayPilotApiError(error); }
}
