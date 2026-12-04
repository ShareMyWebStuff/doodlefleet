import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { getContentCalendarService } from "@/lib/content-calendar/runtime";
import { contentCalendarApiError } from "@/lib/content-calendar/http";

type Context = { params: Promise<{ workspaceId: string; entryId: string; revisionNumber: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, entryId, revisionNumber } = await context.params;
    return artworkFileResponse(await getContentCalendarService().downloadCreative(user, workspaceId, entryId, Number(revisionNumber)), new URL(request.url).searchParams.get("download") === "1");
  } catch (error) { return contentCalendarApiError(error); }
}
