import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getBriefService } from "@/lib/workspaces/brief-runtime";
import { workspaceApiError } from "@/lib/workspaces/http";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const query = new URL(request.url).searchParams;
    return privateJson(await getBriefService().list(user, (await context.params).workspaceId, query.has("page") ? { page: Number(query.get("page")) } : {}));
  } catch (error) { return workspaceApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const record = await getBriefService().create(user, (await context.params).workspaceId, await readJson(request));
    return privateJson({ record }, 201);
  } catch (error) { return workspaceApiError(error); }
}
