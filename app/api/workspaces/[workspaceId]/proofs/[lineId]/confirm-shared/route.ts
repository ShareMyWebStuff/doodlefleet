import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { buyerProofApiError } from "@/lib/buyer-proofs/http";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; lineId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, lineId } = await context.params; return artworkJson(await getBuyerProofService().confirmShared(user, workspaceId, lineId, await readJson(request, 16_384))); }
  catch (error) { return buyerProofApiError(error); }
}
