import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { buyerProofApiError } from "@/lib/buyer-proofs/http";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";

type Context = { params: Promise<{ workspaceId: string; lineId: string; grantId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, lineId, grantId } = await context.params;
    return artworkJson(await getBuyerProofService().revokeView(user, workspaceId, lineId, grantId, await readJson(request, 16_384)));
  } catch (error) { return buyerProofApiError(error); }
}
