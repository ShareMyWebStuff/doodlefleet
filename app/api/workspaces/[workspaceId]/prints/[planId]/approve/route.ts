import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getPrintService } from "@/lib/prints/runtime";
type Context = { params: Promise<{ workspaceId: string; planId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, planId } = await context.params; return artworkJson(await getPrintService().approve(user, workspaceId, planId, await readJson(request))); }
  catch (error) { return artworkApiError(error); }
}
