import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { createApprovalRepository } from "@/lib/workspaces/approvals";
import { workspaceApiError } from "@/lib/workspaces/http";

export async function PATCH(request: Request, context: { params: Promise<{ workspaceId: string; id: string }> }) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, id } = await context.params;
    return privateJson({ request: await createApprovalRepository(getDatabase()).authorizeApprover(user, workspaceId, id, await readJson(request)) });
  } catch (error) { return workspaceApiError(error); }
}
