import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { getSupplierTrackingService } from "@/lib/supplier-tracking/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";

type Context = { params: Promise<{ workspaceId: string; orderId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, orderId } = await context.params;
    const input = await readJson(request, 32_768);
    return artworkJson(await getSupplierTrackingService().recordParcel(user, workspaceId, orderId, input));
  } catch (error) { return workspaceApiError(error); }
}

