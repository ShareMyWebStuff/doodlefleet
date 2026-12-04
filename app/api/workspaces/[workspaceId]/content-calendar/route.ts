import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getContentCalendarService } from "@/lib/content-calendar/runtime";
import { contentCalendarApiError } from "@/lib/content-calendar/http";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params;
    return artworkJson(await getContentCalendarService().list(user, workspaceId));
  } catch (error) { return contentCalendarApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    return artworkJson(await getContentCalendarService().createCampaign(user, workspaceId, await readJson(request, 65_536)), 201);
  } catch (error) { return contentCalendarApiError(error); }
}
