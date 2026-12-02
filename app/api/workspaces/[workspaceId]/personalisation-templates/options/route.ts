import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getPersonalisationService } from "@/lib/personalisation/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; return artworkJson(await getPersonalisationService().options(user, workspaceId, { listingId: new URL(request.url).searchParams.get("listingId") ?? undefined })); } catch (error) { return artworkApiError(error); }
}
