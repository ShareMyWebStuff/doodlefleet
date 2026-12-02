import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getPersonalisationService } from "@/lib/personalisation/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; return artworkJson(await getPersonalisationService().list(user, workspaceId)); } catch (error) { return artworkApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params; return artworkJson(await getPersonalisationService().create(user, workspaceId, await readJson(request)), 201); } catch (error) { return artworkApiError(error); }
}
