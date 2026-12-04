import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getSocialPostService } from "@/lib/social-posts/runtime";
import { socialPostApiError } from "@/lib/social-posts/http";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params;
    return artworkJson(await getSocialPostService().access(user, workspaceId));
  } catch (error) { return socialPostApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    return artworkJson(await getSocialPostService().grant(user, workspaceId, await readJson(request, 65_536)));
  } catch (error) { return socialPostApiError(error); }
}
