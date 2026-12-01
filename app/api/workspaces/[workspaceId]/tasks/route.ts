import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { workspaceApiError } from "@/lib/workspaces/http";
import { createTaskRepository } from "@/lib/workspaces/tasks";

type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId } = await context.params;
    const search = new URL(request.url).searchParams;
    const filters = Object.fromEntries([...new Set(search.keys())].map((key) => {
      const values = search.getAll(key);
      return [key, values.length === 1 ? values[0] : values];
    }));
    return privateJson(await createTaskRepository(getDatabase()).list(user, workspaceId, filters));
  } catch (error) { return workspaceApiError(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId } = await context.params;
    const task = await createTaskRepository(getDatabase()).create(user, workspaceId, await readJson(request));
    return privateJson({ task }, 201);
  } catch (error) { return workspaceApiError(error); }
}
