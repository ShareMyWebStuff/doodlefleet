import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { executePlanCommand } from "@/lib/service-plans/commands";
import { servicePlanApiError } from "@/lib/service-plans/http";
import { getServicePlanService } from "@/lib/service-plans/runtime";

type Context = { params: Promise<{ engagementId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const query = new URL(request.url).searchParams;
    return privateJson(await getServicePlanService().get(user, (await context.params).engagementId, {
      ...(query.has("version") ? { version: Number(query.get("version")) } : {}),
      ...(query.has("historyPage") ? { historyPage: Number(query.get("historyPage")) } : {}),
    }));
  } catch (error) { return servicePlanApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    // A plan contains several bounded long-text fields; legacy endpoints keep
    // their smaller default body limit.
    const result = await executePlanCommand(user, (await context.params).engagementId, await readJson(request, 262_144));
    return privateJson({ result });
  } catch (error) { return servicePlanApiError(error); }
}
