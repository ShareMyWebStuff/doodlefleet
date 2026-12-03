import { requireSession } from "@/lib/auth/session";
import { privateJson } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { getServiceMeasurementsService } from "@/lib/service-measurements/runtime";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  try {
    const { user } = await requireSession(request.headers), { workspaceId } = await context.params;
    const hours = new URL(request.url).searchParams.get("hours") ?? "24";
    return privateJson(await getServiceMeasurementsService().get(user, workspaceId, { hours }));
  } catch (error) { return workspaceApiError(error); }
}
