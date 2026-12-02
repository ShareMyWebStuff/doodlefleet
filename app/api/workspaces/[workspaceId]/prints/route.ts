import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getPrintService } from "@/lib/prints/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; return artworkJson(await getPrintService().listForArtwork(user, workspaceId, new URL(request.url).searchParams.get("artworkId") ?? "")); }
  catch (error) { return artworkApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params; return artworkJson(await getPrintService().create(user, workspaceId, await readJson(request, 65_536)), 201); }
  catch (error) { return artworkApiError(error); }
}
