import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getContentCalendarService } from "@/lib/content-calendar/runtime";
import { contentCalendarApiError } from "@/lib/content-calendar/http";

type Context = { params: Promise<{ workspaceId: string; entryId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, entryId } = await context.params;
    const query = new URL(request.url).searchParams;
    if (query.getAll("revision").length > 1) return artworkJson({ error: "Choose one exact revision." }, 400);
    return artworkJson(await getContentCalendarService().getEntry(user, workspaceId, entryId, query.has("revision") ? { revision: Number(query.get("revision")) } : {}));
  } catch (error) { return contentCalendarApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, entryId } = await context.params;
    return artworkJson(await getContentCalendarService().saveEntry(user, workspaceId, entryId, await readJson(request, 65_536)));
  } catch (error) { return contentCalendarApiError(error); }
}
