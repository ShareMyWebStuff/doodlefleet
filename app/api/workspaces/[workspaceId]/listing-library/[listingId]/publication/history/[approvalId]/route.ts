import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { listingPublicationApiError } from "@/lib/listing-publication/http";
import { getListingPublicationService } from "@/lib/listing-publication/runtime";
type Context = { params: Promise<{ workspaceId: string; listingId: string; approvalId: string }> };
export async function GET(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); const { workspaceId, listingId, approvalId } = await context.params; return artworkJson(await getListingPublicationService().history(user, workspaceId, listingId, approvalId)); }
 catch(error) { return listingPublicationApiError(error); }
}
