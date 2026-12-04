import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getContentCalendarService } from "@/lib/content-calendar/runtime";
import { contentCalendarApiError } from "@/lib/content-calendar/http";

type Context = { params: Promise<{ workspaceId: string; entryId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, entryId } = await context.params;
    return artworkJson(await getContentCalendarService().requestApproval(user, workspaceId, entryId, await readJson(request, 65_536)));
  } catch (error) { return contentCalendarApiError(error); }
}
