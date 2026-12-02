import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { listingEditorApiError, listingLibraryQuery } from "@/lib/listings/http";
import { getListingLibraryService } from "@/lib/listings/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId } = await context.params;
    const url = new URL(request.url);
    return artworkJson(await getListingLibraryService().list(user, workspaceId, { q: listingLibraryQuery(url, "q"), shopId: listingLibraryQuery(url, "shopId"), channel: listingLibraryQuery(url, "channel"), completeness: listingLibraryQuery(url, "completeness"), page: listingLibraryQuery(url, "page") }));
  } catch (error) { return listingEditorApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    return artworkJson(await getListingLibraryService().create(user, workspaceId, await readJson(request, 131_072)));
  } catch (error) { return listingEditorApiError(error); }
}
