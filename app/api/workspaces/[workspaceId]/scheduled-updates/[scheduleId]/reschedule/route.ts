import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { scheduledListingApiError } from "@/lib/scheduled-listings/http";
import { getScheduledListingService } from "@/lib/scheduled-listings/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; scheduleId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, scheduleId } = await context.params; return artworkJson(await getScheduledListingService().reschedule(user, workspaceId, scheduleId, await readJson(request, 65536))); }
  catch (error) { return scheduledListingApiError(error); }
}
