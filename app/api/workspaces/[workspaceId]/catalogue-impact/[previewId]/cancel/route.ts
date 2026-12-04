import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { catalogueImpactApiError } from "@/lib/catalogue-impact/http";
import { getCatalogueImpactService } from "@/lib/catalogue-impact/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; previewId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, previewId } = await context.params; return artworkJson(await getCatalogueImpactService().cancel(user, workspaceId, previewId, await readJson(request, 16384))); }
  catch (error) { return catalogueImpactApiError(error); }
}
