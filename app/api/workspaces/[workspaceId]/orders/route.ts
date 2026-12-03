import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsyReceiptApiError } from "@/lib/etsy-receipts/http";
import { getEtsyReceiptService } from "@/lib/etsy-receipts/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId } = await context.params;
    const query = new URL(request.url).searchParams;
    return artworkJson(await getEtsyReceiptService().list(user, workspaceId, { ...(query.get("shopId") ? { shopId: query.get("shopId")! } : {}), page: Number(query.get("page") ?? "1") }));
  } catch (error) { return etsyReceiptApiError(error); }
}
