import { requireSellerSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { ServiceDeskError } from "@/lib/service-desk/access";
import { serviceDeskApiError } from "@/lib/service-desk/http";
import { getServiceDeskService } from "@/lib/service-desk/runtime";

export async function POST(request: Request) {
  try {
    const { user } = await requireSellerSession(request.headers);
    requireSameOrigin(request);
    const input = await readJson(request);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new ServiceDeskError(400, "Provide an invitation and your own workspace.");
    const object = input as Record<string, unknown>;
    if (Object.keys(object).some((key) => !["token", "workspaceId"].includes(key))) throw new ServiceDeskError(400, "Provide an invitation and your own workspace only.");
    return privateJson(await getServiceDeskService().acceptInvitation(user, object.token, { workspaceId: object.workspaceId }));
  } catch (error) { return serviceDeskApiError(error); }
}
