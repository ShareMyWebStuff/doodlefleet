import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { etsyImportApiError } from "@/lib/etsy-imports/http";
import { getEtsyImportService } from "@/lib/etsy-imports/runtime";

type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function POST(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, listingId } = await context.params; return artworkJson(await getEtsyImportService().prepareReview(user,workspaceId,listingId,await readJson(request))); }
 catch(error) { return etsyImportApiError(error); }
}
