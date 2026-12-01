import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { createApprovalRepository } from "@/lib/workspaces/approvals";
import { workspaceApiError } from "@/lib/workspaces/http";

type Context = { params: Promise<{ workspaceId: string; id: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, id } = await context.params;
    return privateJson(await createApprovalRepository(getDatabase()).options(user, workspaceId, id));
  } catch (error) { return workspaceApiError(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, id } = await context.params;
    return privateJson({ request: await createApprovalRepository(getDatabase()).request(user, workspaceId, id, await readJson(request)) }, 201);
  } catch (error) { return workspaceApiError(error); }
}
