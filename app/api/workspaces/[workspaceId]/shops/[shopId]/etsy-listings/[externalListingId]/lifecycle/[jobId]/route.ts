import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getEtsyLifecycleService } from "@/lib/etsy-lifecycle/runtime";
import { lifecycleFields, EtsyLifecycleValidationError } from "@/lib/etsy-lifecycle/policy";
import { etsyLifecycleApiError } from "@/lib/etsy-lifecycle/http";
type Context = { params: Promise<{ workspaceId: string; shopId: string; externalListingId: string; jobId: string }> };
export async function POST(request: Request, { params }: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request);
    const { workspaceId, shopId, externalListingId, jobId } = await params;
    const input = lifecycleFields(await readJson(request), ["action", "fingerprint", "confirmed", "confirmationTitle", "confirmationShop"]), service = getEtsyLifecycleService();
    const { action, ...confirmation } = input;
    if (action === "confirm") return privateJson({ job: await service.confirm(user, workspaceId, shopId, externalListingId, jobId, confirmation) });
    if (Object.keys(confirmation).length) throw new EtsyLifecycleValidationError("form", "Provide only the fields for this listing action.");
    if (action === "reconcile") return privateJson({ job: await service.reconcile(user, workspaceId, shopId, externalListingId, jobId) });
    if (action === "cancel") return privateJson({ job: await service.cancel(user, workspaceId, shopId, externalListingId, jobId) });
    throw new EtsyLifecycleValidationError("action", "Choose Confirm, Cancel or Check saved result.");
  } catch (error) { return etsyLifecycleApiError(error); }
}
