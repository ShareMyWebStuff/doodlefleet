import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getPersonalisationService } from "@/lib/personalisation/runtime";

type Context = { params: Promise<{ workspaceId: string; templateId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, templateId } = await context.params; return artworkJson(await getPersonalisationService().get(user, workspaceId, templateId)); } catch (error) { return artworkApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, templateId } = await context.params; return artworkJson(await getPersonalisationService().save(user, workspaceId, templateId, await readJson(request, 32_768))); } catch (error) { return artworkApiError(error); }
}
