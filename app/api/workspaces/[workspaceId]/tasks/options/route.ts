import { requireSession } from "@/lib/auth/session";
import { privateJson } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { workspaceApiError } from "@/lib/workspaces/http";
import { createTaskRepository } from "@/lib/workspaces/tasks";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  try {
    const { user } = await requireSession(request.headers);
    return privateJson(await createTaskRepository(getDatabase()).options(user, (await context.params).workspaceId));
  } catch (error) { return workspaceApiError(error); }
}
