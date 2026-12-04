import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getSocialPostService } from "@/lib/social-posts/runtime";
import { socialPostApiError } from "@/lib/social-posts/http";
type Context = { params: Promise<{ workspaceId: string; entryId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, entryId } = await context.params;
    return artworkJson(await getSocialPostService().get(user, workspaceId, entryId));
  } catch (error) { return socialPostApiError(error); }
}
