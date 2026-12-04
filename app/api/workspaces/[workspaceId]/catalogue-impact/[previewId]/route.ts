import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { catalogueImpactApiError } from "@/lib/catalogue-impact/http";
import { getCatalogueImpactService } from "@/lib/catalogue-impact/runtime";
type Context = { params: Promise<{ workspaceId: string; previewId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, previewId } = await context.params; return artworkJson(await getCatalogueImpactService().get(user, workspaceId, previewId)); }
  catch (error) { return catalogueImpactApiError(error); }
}
