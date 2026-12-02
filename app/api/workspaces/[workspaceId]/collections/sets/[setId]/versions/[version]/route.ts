import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { collectionApiError } from "@/lib/collections/http";
import { getCollectionService } from "@/lib/collections/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

type Context = { params: Promise<{ workspaceId: string; setId: string; version: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, setId, version } = await context.params; if (!/^\d+$/u.test(version)) throw new WorkspaceAccessError(404, "Set version not found."); const data = await getCollectionService().getSet(user, workspaceId, setId); const retained = data.versions.find((item) => item.number === Number(version)); if (!retained) throw new WorkspaceAccessError(404, "Set version not found."); return artworkJson(retained); }
  catch (error) { return collectionApiError(error); }
}
