import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { listingPublicationApiError } from "@/lib/listing-publication/http";
import { getListingPublicationService } from "@/lib/listing-publication/runtime";

type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function GET(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); const { workspaceId, listingId } = await context.params; return artworkJson(await getListingPublicationService().get(user, workspaceId, listingId)); }
 catch(error) { return listingPublicationApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, listingId } = await context.params; return artworkJson(await getListingPublicationService().saveSettings(user, workspaceId, listingId, await readJson(request,65_536))); }
 catch(error) { return listingPublicationApiError(error); }
}
