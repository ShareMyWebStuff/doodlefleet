import { requireSession } from "@/lib/auth/session";
import { privateJson } from "@/lib/data/http";
import { getServiceDeskService } from "@/lib/service-desk/runtime";
import { serviceDeskApiError } from "@/lib/service-desk/http";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession(request.headers);
    const query = new URL(request.url).searchParams;
    const result = await getServiceDeskService().list(user, {
      ...(query.has("status") ? { status: query.get("status")! } : {}),
      ...(query.has("assigneeId") ? { assigneeId: query.get("assigneeId")! } : {}),
      ...(query.has("page") ? { page: Number(query.get("page")) } : {}),
    });
    return privateJson(result);
  } catch (error) { return serviceDeskApiError(error); }
}
