import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { getSupplierTrackingService } from "@/lib/supplier-tracking/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";

type Context = { params: Promise<{ workspaceId: string; shopId: string; grantId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, shopId, grantId } = await context.params;
    const input = await readJson(request, 16_384);
    return artworkJson(await getSupplierTrackingService().revoke(user, workspaceId, shopId, { ...(input && typeof input === "object" && !Array.isArray(input) ? input : {}), grantId }));
  } catch (error) { return workspaceApiError(error); }
}

