import { requireSession } from "@/lib/auth/session";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { collectionApiError } from "@/lib/collections/http";
import { getCollectionService } from "@/lib/collections/runtime";

type Context = { params: Promise<{ workspaceId: string; setId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, setId } = await context.params;
    return artworkJson(await getCollectionService().getSet(user, workspaceId, setId));
  } catch (error) { return collectionApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, setId } = await context.params;
    return artworkJson(await getCollectionService().saveSetVersion(user, workspaceId, setId, await readJson(request)));
  } catch (error) { return collectionApiError(error); }
}
