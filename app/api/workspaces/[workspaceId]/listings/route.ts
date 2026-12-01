import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { createDraftRepository } from "@/lib/workspaces/drafts";
import { workspaceApiError } from "@/lib/workspaces/http";

type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId } = await context.params;
    return privateJson({ records: await createDraftRepository(getDatabase()).list(user, workspaceId) });
  } catch (error) { return workspaceApiError(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId } = await context.params;
    const input = await readJson(request);
    return privateJson({ record: await createDraftRepository(getDatabase()).create(user, workspaceId, input) }, 201);
  } catch (error) { return workspaceApiError(error); }
}
