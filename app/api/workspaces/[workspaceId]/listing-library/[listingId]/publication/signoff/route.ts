import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { listingPublicationApiError } from "@/lib/listing-publication/http";
import { getListingPublicationService } from "@/lib/listing-publication/runtime";

type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function POST(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, listingId } = await context.params; return artworkJson(await getListingPublicationService().signoff(user, workspaceId, listingId, await readJson(request,262_144))); }
 catch(error) { return listingPublicationApiError(error); }
}
