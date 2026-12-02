import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { listingProfileApiError } from "@/lib/listing-profiles/http";
import { getListingProfileService } from "@/lib/listing-profiles/runtime";

type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, listingId } = await context.params; return artworkJson(await getListingProfileService().listing(user, workspaceId, listingId)); }
  catch (error) { return listingProfileApiError(error); }
}
