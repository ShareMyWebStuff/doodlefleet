import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { listingProfileApiError } from "@/lib/listing-profiles/http";
import { getListingProfileService } from "@/lib/listing-profiles/runtime";
import { listingEditorFields } from "@/lib/listings/policy";

type Context = { params: Promise<{ workspaceId: string; listingId: string; profileId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, listingId, profileId } = await context.params; listingEditorFields(await readJson(request), []); return artworkJson(await getListingProfileService().preview(user, workspaceId, profileId, listingId)); }
  catch (error) { return listingProfileApiError(error); }
}
