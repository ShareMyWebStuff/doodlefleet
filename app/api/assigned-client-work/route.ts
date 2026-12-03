import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { assignedClientWorkApiError } from "@/lib/assigned-client-work/http";
import { getAssignedClientWorkService } from "@/lib/assigned-client-work/runtime";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession(request.headers);
    const query = new URL(request.url).searchParams;
    const filters = Object.fromEntries([...new Set(query.keys())].map((key) => [key, query.getAll(key).length === 1 ? query.get(key) : query.getAll(key)]));
    return artworkJson(await getAssignedClientWorkService().list(user, filters));
  } catch (error) { return assignedClientWorkApiError(error); }
}
