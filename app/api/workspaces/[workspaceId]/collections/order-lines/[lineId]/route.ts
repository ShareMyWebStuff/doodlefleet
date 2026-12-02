import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { collectionApiError } from "@/lib/collections/http";
import { getCollectionService } from "@/lib/collections/runtime";

type Context = { params: Promise<{ workspaceId: string; lineId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); const { workspaceId, lineId } = await context.params;
    return artworkJson(await getCollectionService().getOrderLine(user, workspaceId, lineId));
  } catch (error) { return collectionApiError(error); }
}
