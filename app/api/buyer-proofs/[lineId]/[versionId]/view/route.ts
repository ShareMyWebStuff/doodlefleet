import { artworkFields } from "@/lib/artwork/policy";
import { artworkJson } from "@/lib/artwork/http";
import { buyerProofApiError } from "@/lib/buyer-proofs/http";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ lineId: string; versionId: string }> };
export async function POST(request: Request, context: Context) {
  try { requireSameOrigin(request); const { lineId, versionId } = await context.params; const input = artworkFields(await readJson(request, 16_384), ["token"]); return artworkJson(await getBuyerProofService().publicGet(input.token, lineId, versionId)); }
  catch (error) { return buyerProofApiError(error); }
}
