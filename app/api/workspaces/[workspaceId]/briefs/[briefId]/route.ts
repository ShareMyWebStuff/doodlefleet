import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { executeBriefCommand } from "@/lib/workspaces/brief-commands";
import { getBriefService } from "@/lib/workspaces/brief-runtime";
import { workspaceApiError } from "@/lib/workspaces/http";

type Context = { params: Promise<{ workspaceId: string; briefId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, briefId } = await context.params;
    const query = new URL(request.url).searchParams;
    return privateJson(await getBriefService().get(user, workspaceId, briefId, {
      ...(query.has("version") ? { version: Number(query.get("version")) } : {}),
      ...(query.has("historyPage") ? { historyPage: Number(query.get("historyPage")) } : {}),
    }));
  } catch (error) { return workspaceApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, briefId } = await context.params;
    return privateJson({ result: await executeBriefCommand(user, workspaceId, briefId, await readJson(request, 262_144)) });
  } catch (error) { return workspaceApiError(error); }
}
