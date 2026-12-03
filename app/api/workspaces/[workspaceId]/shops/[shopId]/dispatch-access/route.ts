import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { getSupplierTrackingService } from "@/lib/supplier-tracking/runtime";

type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, shopId } = await context.params;
    return artworkJson(await getSupplierTrackingService().grants(user, workspaceId, shopId));
  } catch (error) { return workspaceApiError(error); }
}

