import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkFileResponse } from "@/lib/artwork/http";
import { getMockupService } from "@/lib/mockups/runtime";
type Context = { params: Promise<{ workspaceId: string; templateId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, templateId } = await context.params; const query = new URL(request.url).searchParams; const selector = query.has("version") ? { version: Number(query.get("version")) } : { testId: query.get("testId") ?? "" }; return artworkFileResponse(await getMockupService().downloadPreview(user, workspaceId, templateId, selector), query.get("download") === "1"); } catch (error) { return artworkApiError(error); }
}
