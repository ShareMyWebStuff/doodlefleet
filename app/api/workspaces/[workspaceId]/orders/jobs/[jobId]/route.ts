import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsyReceiptApiError } from "@/lib/etsy-receipts/http";
import { getEtsyReceiptService } from "@/lib/etsy-receipts/runtime";
type Context = { params: Promise<{ workspaceId: string; jobId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, jobId } = await context.params;
    return artworkJson(await getEtsyReceiptService().job(user, workspaceId, jobId));
  } catch (error) { return etsyReceiptApiError(error); }
}
