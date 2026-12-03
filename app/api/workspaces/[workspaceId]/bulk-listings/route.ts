import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { bulkListingApiError } from "@/lib/bulk-listings/http";
import { getBulkListingService } from "@/lib/bulk-listings/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; return artworkJson(await getBulkListingService().list(user, workspaceId)); }
  catch (error) { return bulkListingApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params; return artworkJson(await getBulkListingService().preview(user, workspaceId, await readJson(request, 262_144)), 201); }
  catch (error) { return bulkListingApiError(error); }
}
