import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { listingProfileApiError } from "@/lib/listing-profiles/http";
import { getListingProfileService } from "@/lib/listing-profiles/runtime";

type Context = { params: Promise<{ workspaceId: string; listingId: string; profileId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, listingId, profileId } = await context.params; return artworkJson(await getListingProfileService().apply(user, workspaceId, profileId, listingId, await readJson(request))); }
  catch (error) { return listingProfileApiError(error); }
}
