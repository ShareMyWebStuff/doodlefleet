import { requireSession } from "@/lib/auth/session";
import { workspaceApiError } from "@/lib/workspaces/http";
import { getOperationalAlertService } from "@/lib/operational-alerts/runtime";
export async function GET(request: Request, context: { params: Promise<{ workspaceId: string; alertId: string }> }) {
  try {
    const { user } = await requireSession(request.headers), { workspaceId, alertId } = await context.params;
    const { href } = await getOperationalAlertService().destination(user, workspaceId, alertId);
    // The destination is rebuilt by the source workflow after current access
    // checks; a stored URL or user-supplied return destination is never used.
    return new Response(null, { status: 303, headers: { Location: href, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) { return workspaceApiError(error); }
}
