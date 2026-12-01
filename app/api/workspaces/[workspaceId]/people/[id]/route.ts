import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { jsonObject, workspaceApiError } from "@/lib/workspaces/http";
import { getInvitationService } from "@/lib/workspaces/runtime";

type Context = { params: Promise<{ workspaceId: string; id: string }> };

export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, id } = await context.params;
    const { action } = jsonObject(await readJson(request));
    const service = getInvitationService();
    if (action === "resend") return privateJson(await service.resend(user, workspaceId, id));
    if (action !== "cancel") throw new WorkspaceAccessError(400, "Choose resend or cancel.");
    await service.cancel(user, workspaceId, id);
    return privateJson({ success: true });
  } catch (error) { return workspaceApiError(error); }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, id } = await context.params;
    await getInvitationService().revoke(user, workspaceId, id);
    return privateJson({ success: true });
  } catch (error) { return workspaceApiError(error); }
}
