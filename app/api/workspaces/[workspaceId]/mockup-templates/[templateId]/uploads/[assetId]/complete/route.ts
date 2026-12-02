import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { jsonObject } from "@/lib/workspaces/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { getMockupService } from "@/lib/mockups/runtime";
type Context = { params: Promise<{ workspaceId: string; templateId: string; assetId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, templateId, assetId } = await context.params; if (Object.keys(jsonObject(await readJson(request))).length) throw new WorkspaceAccessError(400, "Complete only the stored source named by this upload."); return artworkJson(await getMockupService().completeUpload(user, workspaceId, templateId, { assetId })); } catch (error) { return artworkApiError(error); }
}
