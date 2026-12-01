import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { etsyApiError } from "@/lib/etsy/http";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import { executeEtsyConnectionCommand } from "@/lib/etsy/commands";

type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const session = await requireSession(request.headers);
    const { workspaceId, shopId } = await context.params;
    return privateJson(await getEtsyConnectionService().get(session.user, workspaceId, shopId, session.session.id));
  } catch (error) { return etsyApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const session = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, shopId } = await context.params;
    return privateJson({ result: await executeEtsyConnectionCommand(session.user, session.session.id, workspaceId, shopId, await readJson(request)) });
  } catch (error) { return etsyApiError(error); }
}
