import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { buyerProofApiError } from "@/lib/buyer-proofs/http";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";
type Context = { params: Promise<{ workspaceId: string; lineId: string; versionId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, lineId, versionId } = await context.params; return artworkFileResponse(await getBuyerProofService().productionFile(user, workspaceId, lineId, { versionId }), new URL(request.url).searchParams.get("download") === "1"); }
  catch (error) { return buyerProofApiError(error); }
}
