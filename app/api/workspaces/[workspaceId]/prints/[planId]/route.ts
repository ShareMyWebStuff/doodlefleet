import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getPrintService } from "@/lib/prints/runtime";

type Context = { params: Promise<{ workspaceId: string; planId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, planId } = await context.params; return artworkJson(await getPrintService().get(user, workspaceId, planId)); }
  catch (error) { return artworkApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, planId } = await context.params; return artworkJson(await getPrintService().save(user, workspaceId, planId, await readJson(request, 65_536))); }
  catch (error) { return artworkApiError(error); }
}
