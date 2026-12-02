import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkFileResponse } from "@/lib/artwork/http";
import { getMockupService } from "@/lib/mockups/runtime";
type Context = { params: Promise<{ workspaceId: string; templateId: string; assetId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, templateId, assetId } = await context.params; return artworkFileResponse(await getMockupService().downloadAsset(user, workspaceId, templateId, assetId), new URL(request.url).searchParams.get("download") === "1"); } catch (error) { return artworkApiError(error); }
}
