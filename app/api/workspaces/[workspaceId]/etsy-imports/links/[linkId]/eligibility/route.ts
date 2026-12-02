import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsyImportApiError } from "@/lib/etsy-imports/http";
import { getEtsyImportService } from "@/lib/etsy-imports/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
type Context = { params: Promise<{ workspaceId: string; linkId: string }> };
export async function GET(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); const { workspaceId, linkId } = await context.params; const query = new URL(request.url).searchParams; if (query.getAll("externalVariationId").length !== 1 || query.getAll("market").length > 1) throw new WorkspaceAccessError(400,"Choose one external variation and market."); return artworkJson(await getEtsyImportService().productionEligibility(user,workspaceId,linkId,{externalVariationId:query.get("externalVariationId"),market:query.get("market") ?? "GB"})); }
 catch(error) { return etsyImportApiError(error); }
}
