import { alertGet } from "@/lib/operational-alerts/http";
import { getOperationalAlertService } from "@/lib/operational-alerts/runtime";
export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  return alertGet(request, context, (actor, { workspaceId }) => {
    const query = new URL(request.url).searchParams;
    return getOperationalAlertService().list(actor, workspaceId, { status: query.get("status") ?? "open", type: query.get("type") ?? "all", page: query.get("page") ?? "1" });
  });
}
