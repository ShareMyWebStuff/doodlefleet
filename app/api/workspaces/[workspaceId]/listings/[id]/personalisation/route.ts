import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkJson } from "@/lib/artwork/http";
import { getPersonalisationService } from "@/lib/personalisation/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
type Context = { params: Promise<{ workspaceId: string; id: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, id } = await context.params; const query = new URL(request.url).searchParams;
    if (query.getAll("purchaseAt").length !== 1 || query.getAll("importedAt").length > 1) throw new WorkspaceAccessError(400, "Provide one purchase timestamp with a timezone; import time is optional.");
    return artworkJson(await getPersonalisationService().effectiveForPurchase(user, workspaceId, id, { purchaseAt: query.get("purchaseAt"), importedAt: query.get("importedAt") ?? undefined }));
  } catch (error) { return artworkApiError(error); }
}
