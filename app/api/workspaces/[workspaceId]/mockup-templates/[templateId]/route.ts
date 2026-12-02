import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getMockupService } from "@/lib/mockups/runtime";
type Context = { params: Promise<{ workspaceId: string; templateId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, templateId } = await context.params; return artworkJson(await getMockupService().get(user, workspaceId, templateId)); } catch (error) { return artworkApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, templateId } = await context.params; return artworkJson(await getMockupService().saveDraft(user, workspaceId, templateId, await readJson(request, 65_536))); } catch (error) { return artworkApiError(error); }
}
