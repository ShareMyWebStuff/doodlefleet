import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { singleCollectionQuery, collectionApiError } from "@/lib/collections/http";
import { getCollectionService } from "@/lib/collections/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    return artworkJson(await getCollectionService().createSet(user, workspaceId, await readJson(request)), 201);
  } catch (error) { return collectionApiError(error); }
}

export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId } = await context.params; const url = new URL(request.url); return artworkJson(await getCollectionService().listSets(user, workspaceId, { q: singleCollectionQuery(url, "q"), sku: singleCollectionQuery(url, "sku") })); }
  catch (error) { return collectionApiError(error); }
}
