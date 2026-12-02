import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsyImportApiError } from "@/lib/etsy-imports/http";
import { getEtsyImportService } from "@/lib/etsy-imports/runtime";

type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function GET(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); const { workspaceId, listingId } = await context.params; return artworkJson(await getEtsyImportService().listing(user,workspaceId,listingId)); }
 catch(error) { return etsyImportApiError(error); }
}
