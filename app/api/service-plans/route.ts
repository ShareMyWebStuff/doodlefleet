import { requireSession } from "@/lib/auth/session";
import { privateJson } from "@/lib/data/http";
import { servicePlanApiError } from "@/lib/service-plans/http";
import { getServicePlanService } from "@/lib/service-plans/runtime";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession(request.headers);
    const query = new URL(request.url).searchParams;
    return privateJson(await getServicePlanService().list(user, {
      ...(query.has("workspace") ? { workspaceId: query.get("workspace")! } : {}),
      ...(query.has("page") ? { page: Number(query.get("page")) } : {}),
    }));
  } catch (error) { return servicePlanApiError(error); }
}
