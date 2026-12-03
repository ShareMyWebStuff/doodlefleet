import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { getSupplierTrackingService } from "@/lib/supplier-tracking/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";

type Context = { params: Promise<{ workspaceId: string; orderId: string; parcelId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, orderId, parcelId } = await context.params;
    const input = await readJson(request, 16_384);
    return artworkJson(await getSupplierTrackingService().recordDelivery(user, workspaceId, orderId, parcelId, input));
  } catch (error) { return workspaceApiError(error); }
}

