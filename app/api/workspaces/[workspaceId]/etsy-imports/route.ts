import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { etsyImportApiError } from "@/lib/etsy-imports/http";
import { getEtsyImportService } from "@/lib/etsy-imports/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; return artworkJson(await getEtsyImportService().options(user,workspaceId)); }
 catch(error) { return etsyImportApiError(error); }
}
export async function POST(request: Request, context: Context) {
 try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params; return artworkJson(await getEtsyImportService().preview(user,workspaceId,await readJson(request))); }
 catch(error) { return etsyImportApiError(error); }
}
