import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { etsyImportApiError } from "@/lib/etsy-imports/http";
import { getEtsyImportService } from "@/lib/etsy-imports/runtime";

type Context = { params: Promise<{ workspaceId: string; batchId: string }> };
export async function GET(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); const { workspaceId, batchId } = await context.params; return artworkJson(await getEtsyImportService().get(user,workspaceId,batchId)); }
 catch(error) { return etsyImportApiError(error); }
}
