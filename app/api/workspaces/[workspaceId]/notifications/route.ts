import { requireSession } from "@/lib/auth/session";
import { privateJson } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { createApprovalRepository } from "@/lib/workspaces/approvals";
import { workspaceApiError } from "@/lib/workspaces/http";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  try {
    const { user } = await requireSession(request.headers);
    return privateJson({ notifications: await createApprovalRepository(getDatabase()).notifications(user, (await context.params).workspaceId) });
  } catch (error) { return workspaceApiError(error); }
}
