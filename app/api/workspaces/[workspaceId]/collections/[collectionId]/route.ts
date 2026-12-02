import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { collectionApiError } from "@/lib/collections/http";
import { getCollectionService } from "@/lib/collections/runtime";

type Context = { params: Promise<{ workspaceId: string; collectionId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, collectionId } = await context.params;
    return artworkJson(await getCollectionService().getCollection(user, workspaceId, collectionId));
  } catch (error) { return collectionApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, collectionId } = await context.params;
    return artworkJson(await getCollectionService().saveCollection(user, workspaceId, collectionId, await readJson(request)));
  } catch (error) { return collectionApiError(error); }
}
