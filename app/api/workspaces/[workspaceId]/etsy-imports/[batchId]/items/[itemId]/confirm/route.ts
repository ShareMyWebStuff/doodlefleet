import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { etsyImportApiError } from "@/lib/etsy-imports/http";
import { getEtsyImportService } from "@/lib/etsy-imports/runtime";

type Context = { params: Promise<{ workspaceId: string; batchId: string; itemId: string }> };
export async function POST(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, batchId, itemId } = await context.params; return artworkJson(await getEtsyImportService().confirmItem(user,workspaceId,batchId,itemId,await readJson(request,2_097_152))); }
 catch(error) { return etsyImportApiError(error); }
}
