import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { collectionApiError, singleCollectionQuery } from "@/lib/collections/http";
import { getCollectionService } from "@/lib/collections/runtime";

type Context = { params: Promise<{ workspaceId: string; setId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, setId } = await context.params; const url = new URL(request.url); return artworkJson(await getCollectionService().eligibility(user, workspaceId, setId, { version: Number(singleCollectionQuery(url, "version")), market: singleCollectionQuery(url, "market", "GB")! })); }
  catch (error) { return collectionApiError(error); }
}
