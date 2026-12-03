import { alertGet, alertPost } from "@/lib/operational-alerts/http";
import { getOperationalAlertService } from "@/lib/operational-alerts/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) { return alertGet(request, context, (actor, { workspaceId }) => getOperationalAlertService().preferences(actor, workspaceId)); }
export async function POST(request: Request, context: Context) { return alertPost(request, context, (actor, { workspaceId }, input) => getOperationalAlertService().savePreferences(actor, workspaceId, input)); }
