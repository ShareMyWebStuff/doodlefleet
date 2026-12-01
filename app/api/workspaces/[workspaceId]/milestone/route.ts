import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { createHomeRepository } from "@/lib/workspaces/home";
import { workspaceApiError } from "@/lib/workspaces/http";

type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    return privateJson(await createHomeRepository(getDatabase()).milestoneOptions(user, (await context.params).workspaceId));
  } catch (error) { return workspaceApiError(error); }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    return privateJson(await createHomeRepository(getDatabase()).setMilestone(user, (await context.params).workspaceId, await readJson(request)));
  } catch (error) { return workspaceApiError(error); }
}
