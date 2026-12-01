import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { jsonObject, workspaceApiError } from "@/lib/workspaces/http";
import { getInvitationService } from "@/lib/workspaces/runtime";

export async function POST(request: Request) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { token } = jsonObject(await readJson(request));
    return privateJson(await getInvitationService().accept(user, token));
  } catch (error) { return workspaceApiError(error); }
}
