import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { listingPublicationApiError } from "@/lib/listing-publication/http";
import { getListingPublicationService } from "@/lib/listing-publication/runtime";
type Context = { params: Promise<{ workspaceId: string; listingId: string; approvalId: string; itemId: string }> };
export async function GET(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); const { workspaceId, listingId, approvalId, itemId } = await context.params; return artworkFileResponse(await getListingPublicationService().downloadHistoryMedia(user, workspaceId, listingId, approvalId,itemId),false); }
 catch(error) { return listingPublicationApiError(error); }
}
