import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getPersonalisationService } from "@/lib/personalisation/runtime";

type Context = { params: Promise<{ workspaceId: string; templateId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, templateId } = await context.params; return artworkJson(await getPersonalisationService().requestApproval(user, workspaceId, templateId, await readJson(request))); } catch (error) { return artworkApiError(error); }
}
