import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { createDraftRepository } from "@/lib/workspaces/drafts";
import { workspaceApiError } from "@/lib/workspaces/http";

type Context = { params: Promise<{ workspaceId: string; id: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, id } = await context.params;
    return privateJson({ record: await createDraftRepository(getDatabase()).get(user, workspaceId, id) });
  } catch (error) { return workspaceApiError(error); }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, id } = await context.params;
    const input = await readJson(request);
    return privateJson({ record: await createDraftRepository(getDatabase()).update(user, workspaceId, id, input) });
  } catch (error) { return workspaceApiError(error); }
}
