import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { collectionApiError } from "@/lib/collections/http";
import { getCollectionService } from "@/lib/collections/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId } = await context.params;
    return artworkJson(await getCollectionService().listCollections(user, workspaceId));
  } catch (error) { return collectionApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    return artworkJson(await getCollectionService().createCollection(user, workspaceId, await readJson(request)), 201);
  } catch (error) { return collectionApiError(error); }
}
