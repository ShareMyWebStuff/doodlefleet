import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getRenderJobService } from "@/lib/render-jobs/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId } = await context.params;
    return artworkJson(await getRenderJobService().list(user, workspaceId, { page: new URL(request.url).searchParams.get("page") ?? "1" }));
  } catch (error) { return artworkApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request);
    const { workspaceId } = await context.params;
    return artworkJson(await getRenderJobService().queue(user, workspaceId, await readJson(request)), 201);
  } catch (error) { return artworkApiError(error); }
}
