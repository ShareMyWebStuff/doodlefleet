import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { digitalFilePackApiError } from "@/lib/digital-file-packs/http";
import { getDigitalFilePackService } from "@/lib/digital-file-packs/runtime";
type Context = { params: Promise<{ workspaceId: string; listingId: string; revisionId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, listingId, revisionId } = await context.params; return artworkJson(await getDigitalFilePackService().version(user, workspaceId, listingId, revisionId)); }
  catch (error) { return digitalFilePackApiError(error); }
}
