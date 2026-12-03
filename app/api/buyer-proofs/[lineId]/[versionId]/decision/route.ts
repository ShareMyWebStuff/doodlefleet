import { artworkFields } from "@/lib/artwork/policy";
import { artworkJson } from "@/lib/artwork/http";
import { buyerProofApiError } from "@/lib/buyer-proofs/http";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ lineId: string; versionId: string }> };
export async function POST(request: Request, context: Context) {
  try { requireSameOrigin(request); const { lineId, versionId } = await context.params; const input = artworkFields(await readJson(request, 16_384), ["token", "decision", "comment", "confirmed", "requestKey"]); const { token, ...decision } = input; return artworkJson(await getBuyerProofService().decide(token, lineId, versionId, decision)); }
  catch (error) { return buyerProofApiError(error); }
}
