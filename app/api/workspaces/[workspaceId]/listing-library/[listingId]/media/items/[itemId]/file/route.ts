import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { listingEditorApiError, listingLibraryQuery } from "@/lib/listings/http";
import { getListingLibraryService } from "@/lib/listings/runtime";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string; listingId: string; itemId: string }> }) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, listingId, itemId } = await context.params;
    const url = new URL(request.url);
    return artworkFileResponse(await getListingLibraryService().downloadMedia(user, workspaceId, listingId, itemId, { versionId: listingLibraryQuery(url, "versionId") ?? "", checksum: listingLibraryQuery(url, "checksum") ?? "" }), new URL(request.url).searchParams.get("download") === "1");
  } catch (error) { return listingEditorApiError(error); }
}
