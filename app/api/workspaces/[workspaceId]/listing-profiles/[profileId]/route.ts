import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { listingProfileApiError } from "@/lib/listing-profiles/http";
import { getListingProfileService } from "@/lib/listing-profiles/runtime";

type Context = { params: Promise<{ workspaceId: string; profileId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, profileId } = await context.params; return artworkJson(await getListingProfileService().get(user, workspaceId, profileId)); }
  catch (error) { return listingProfileApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, profileId } = await context.params; return artworkJson(await getListingProfileService().revise(user, workspaceId, profileId, await readJson(request, 65_536))); }
  catch (error) { return listingProfileApiError(error); }
}
