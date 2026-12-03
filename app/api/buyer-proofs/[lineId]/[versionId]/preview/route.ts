import { artworkFields } from "@/lib/artwork/policy";
import { artworkFileResponse } from "@/lib/artwork/http";
import { buyerProofApiError } from "@/lib/buyer-proofs/http";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ lineId: string; versionId: string }> };
export async function POST(request: Request, context: Context) {
  try { requireSameOrigin(request); const { lineId, versionId } = await context.params; const input = artworkFields(await readJson(request, 16_384), ["token"]); return artworkFileResponse(await getBuyerProofService().publicPreview(input.token, lineId, versionId), false); }
  catch (error) { return buyerProofApiError(error); }
}
