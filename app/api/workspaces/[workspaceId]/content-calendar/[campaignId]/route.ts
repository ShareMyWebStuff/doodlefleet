import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getContentCalendarService } from "@/lib/content-calendar/runtime";
import { contentCalendarApiError } from "@/lib/content-calendar/http";

type Context = { params: Promise<{ workspaceId: string; campaignId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, campaignId } = await context.params;
    return artworkJson(await getContentCalendarService().getCampaign(user, workspaceId, campaignId));
  } catch (error) { return contentCalendarApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, campaignId } = await context.params;
    return artworkJson(await getContentCalendarService().saveCampaign(user, workspaceId, campaignId, await readJson(request, 65_536)));
  } catch (error) { return contentCalendarApiError(error); }
}
