import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { collectionApiError, singleCollectionQuery } from "@/lib/collections/http";
import { getCollectionService } from "@/lib/collections/runtime";

type Context = { params: Promise<{ workspaceId: string; setId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, setId } = await context.params; return artworkJson(await getCollectionService().resolveAtPurchase(user, workspaceId, setId, { purchaseAt: singleCollectionQuery(new URL(request.url), "purchaseAt") ?? "" })); }
  catch (error) { return collectionApiError(error); }
}
