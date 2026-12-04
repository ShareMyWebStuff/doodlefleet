import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { scheduledListingApiError } from "@/lib/scheduled-listings/http";
import { getScheduledListingService } from "@/lib/scheduled-listings/runtime";
type Context = { params: Promise<{ workspaceId: string; scheduleId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, scheduleId } = await context.params; return artworkJson(await getScheduledListingService().get(user, workspaceId, scheduleId)); }
  catch (error) { return scheduledListingApiError(error); }
}
