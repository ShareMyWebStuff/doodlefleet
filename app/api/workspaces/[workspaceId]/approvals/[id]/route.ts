import { requireSession } from "@/lib/auth/session";
import { privateJson } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { createApprovalRepository } from "@/lib/workspaces/approvals";
import { workspaceApiError } from "@/lib/workspaces/http";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string; id: string }> }) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, id } = await context.params;
    return privateJson({ request: await createApprovalRepository(getDatabase()).get(user, workspaceId, id) });
  } catch (error) { return workspaceApiError(error); }
}
