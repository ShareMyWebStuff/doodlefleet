import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { bulkListingApiError } from "@/lib/bulk-listings/http";
import { getBulkListingService } from "@/lib/bulk-listings/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";
type Context = { params: Promise<{ workspaceId: string; batchId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, batchId } = await context.params; return artworkJson(await getBulkListingService().reconcile(user, workspaceId, batchId, await readJson(request))); }
  catch (error) { return bulkListingApiError(error); }
}
