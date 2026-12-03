import { alertGet } from "@/lib/operational-alerts/http";
import { getOperationalAlertService } from "@/lib/operational-alerts/runtime";
export async function GET(request: Request, context: { params: Promise<{ workspaceId: string; alertId: string }> }) {
  return alertGet(request, context, (actor, { workspaceId, alertId }) => getOperationalAlertService().detail(actor, workspaceId, alertId));
}
