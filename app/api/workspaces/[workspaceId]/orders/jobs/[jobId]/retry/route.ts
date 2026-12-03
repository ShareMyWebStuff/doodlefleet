import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsyReceiptApiError } from "@/lib/etsy-receipts/http";
import { getEtsyReceiptService } from "@/lib/etsy-receipts/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; jobId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, jobId } = await context.params;
    return artworkJson(await getEtsyReceiptService().retry(user, workspaceId, jobId, await readJson(request)));
  } catch (error) { return etsyReceiptApiError(error); }
}
