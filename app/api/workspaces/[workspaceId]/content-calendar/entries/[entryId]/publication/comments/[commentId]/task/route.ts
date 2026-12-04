import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getSocialPostService } from "@/lib/social-posts/runtime";
import { socialPostApiError } from "@/lib/social-posts/http";
type Context = { params: Promise<{ workspaceId: string; entryId: string; commentId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, entryId, commentId } = await context.params;
    return artworkJson(await getSocialPostService().assignComment(user, workspaceId, entryId, commentId, await readJson(request, 65_536)));
  } catch (error) { return socialPostApiError(error); }
}
