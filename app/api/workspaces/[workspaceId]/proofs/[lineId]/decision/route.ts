import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { requireSameOrigin } from "@/lib/data/http";
import { buyerProofApiError } from "@/lib/buyer-proofs/http";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";

type Context = { params: Promise<{ workspaceId: string; lineId: string }> };
/** Staff sessions and preview grants cannot stand in for buyer consent. */
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, lineId } = await context.params;
    return artworkJson(await getBuyerProofService().denyStaffDecision(user, workspaceId, lineId));
  } catch (error) { return buyerProofApiError(error); }
}
