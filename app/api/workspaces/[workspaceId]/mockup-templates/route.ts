import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getMockupService } from "@/lib/mockups/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; const query = new URL(request.url).searchParams; return artworkJson(await getMockupService().list(user, workspaceId, { page: query.get("page") ?? "1", archived: query.get("archived") === "true" })); } catch (error) { return artworkApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params; return artworkJson(await getMockupService().create(user, workspaceId, await readJson(request)), 201); } catch (error) { return artworkApiError(error); }
}
