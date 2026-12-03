import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { assignedClientWorkApiError } from "@/lib/assigned-client-work/http";
import { getAssignedClientWorkService } from "@/lib/assigned-client-work/runtime";

export async function POST(request: Request) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    return artworkJson(await getAssignedClientWorkService().createExport(user, await readJson(request)));
  } catch (error) { return assignedClientWorkApiError(error); }
}
