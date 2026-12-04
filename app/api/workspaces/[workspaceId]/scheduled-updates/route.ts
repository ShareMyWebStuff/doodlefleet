import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { scheduledListingApiError } from "@/lib/scheduled-listings/http";
import { getScheduledListingService } from "@/lib/scheduled-listings/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; return artworkJson(await getScheduledListingService().list(user, workspaceId)); }
  catch (error) { return scheduledListingApiError(error); }
}
