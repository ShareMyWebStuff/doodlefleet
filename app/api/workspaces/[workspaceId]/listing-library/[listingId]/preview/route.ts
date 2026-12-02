import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { listingEditorApiError } from "@/lib/listings/http";
import { getListingLibraryService } from "@/lib/listings/runtime";

type Context = { params: Promise<{ workspaceId: string; listingId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, listingId } = await context.params;
    return artworkJson(await getListingLibraryService().preview(user, workspaceId, listingId));
  } catch (error) { return listingEditorApiError(error); }
}
