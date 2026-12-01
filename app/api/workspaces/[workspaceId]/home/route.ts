import { requireSession } from "@/lib/auth/session";
import { privateJson } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { createHomeRepository } from "@/lib/workspaces/home";
import { workspaceApiError } from "@/lib/workspaces/http";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  try {
    const { user } = await requireSession(request.headers);
    return privateJson(await createHomeRepository(getDatabase()).get(user, (await context.params).workspaceId));
  } catch (error) { return workspaceApiError(error); }
}
