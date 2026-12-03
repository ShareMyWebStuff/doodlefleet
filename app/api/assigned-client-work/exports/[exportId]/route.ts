import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { assignedClientWorkApiError } from "@/lib/assigned-client-work/http";
import { getAssignedClientWorkService } from "@/lib/assigned-client-work/runtime";

type Context = { params: Promise<{ exportId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    return artworkJson(await getAssignedClientWorkService().export(user, (await context.params).exportId));
  } catch (error) { return assignedClientWorkApiError(error); }
}
