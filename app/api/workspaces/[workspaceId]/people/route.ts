import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { jsonObject, workspaceApiError } from "@/lib/workspaces/http";
import { getInvitationService } from "@/lib/workspaces/runtime";

type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    return privateJson(await getInvitationService().people(user, (await context.params).workspaceId));
  } catch (error) { return workspaceApiError(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { email, role } = jsonObject(await readJson(request));
    return privateJson(await getInvitationService().invite(user, (await context.params).workspaceId, email, role), 201);
  } catch (error) { return workspaceApiError(error); }
}
