import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { executeEnquiryCommand } from "@/lib/service-desk/commands";
import { serviceDeskApiError } from "@/lib/service-desk/http";
import { getServiceDeskService } from "@/lib/service-desk/runtime";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    return privateJson(await getServiceDeskService().get(user, (await context.params).id));
  } catch (error) { return serviceDeskApiError(error); }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const result = await executeEnquiryCommand(user, (await context.params).id, await readJson(request));
    return privateJson({ result });
  } catch (error) { return serviceDeskApiError(error); }
}
