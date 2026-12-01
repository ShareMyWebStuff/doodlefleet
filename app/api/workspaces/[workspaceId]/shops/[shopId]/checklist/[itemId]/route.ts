import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { executeShopChecklistCommand } from "@/lib/workspaces/shop-checklist-commands";
import { getShopChecklistService } from "@/lib/workspaces/shop-checklist-runtime";

type Context = { params: Promise<{ workspaceId: string; shopId: string; itemId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, shopId, itemId } = await context.params;
    const query = new URL(request.url).searchParams;
    return privateJson(await getShopChecklistService().getItem(user, workspaceId, shopId, itemId, {
      ...(query.has("version") ? { version: Number(query.get("version")) } : {}),
      ...(query.has("historyPage") ? { historyPage: Number(query.get("historyPage")) } : {}),
    }));
  } catch (error) { return workspaceApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, shopId, itemId } = await context.params;
    return privateJson({ result: await executeShopChecklistCommand(user, workspaceId, shopId, itemId, await readJson(request, 65_536)) });
  } catch (error) { return workspaceApiError(error); }
}
