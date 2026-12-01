import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { workspaceApiError } from "@/lib/workspaces/http";
import { createTaskRepository } from "@/lib/workspaces/tasks";

type Context = { params: Promise<{ workspaceId: string; id: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, id } = await context.params;
    return privateJson({ task: await createTaskRepository(getDatabase()).get(user, workspaceId, id) });
  } catch (error) { return workspaceApiError(error); }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, id } = await context.params;
    return privateJson({ task: await createTaskRepository(getDatabase()).update(user, workspaceId, id, await readJson(request)) });
  } catch (error) { return workspaceApiError(error); }
}
