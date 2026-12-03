import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { bulkListingApiError } from "@/lib/bulk-listings/http";
import { getBulkListingService } from "@/lib/bulk-listings/runtime";
type Context = { params: Promise<{ workspaceId: string; batchId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, batchId } = await context.params; return artworkJson(await getBulkListingService().get(user, workspaceId, batchId)); }
  catch (error) { return bulkListingApiError(error); }
}
