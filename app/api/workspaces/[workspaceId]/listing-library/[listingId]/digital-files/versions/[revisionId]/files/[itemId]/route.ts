import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { digitalFilePackApiError } from "@/lib/digital-file-packs/http";
import { getDigitalFilePackService } from "@/lib/digital-file-packs/runtime";
type Context = { params: Promise<{ workspaceId: string; listingId: string; revisionId: string; itemId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, listingId, revisionId, itemId } = await context.params; const file = await getDigitalFilePackService().download(user, workspaceId, listingId, revisionId, itemId); return artworkFileResponse(file, new URL(request.url).searchParams.get("download") === "1"); }
  catch (error) { return digitalFilePackApiError(error); }
}
