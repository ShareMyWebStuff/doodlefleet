import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { getShopChecklistService } from "@/lib/workspaces/shop-checklist-runtime";

type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, shopId } = await context.params;
    const query = new URL(request.url).searchParams;
    return privateJson(await getShopChecklistService().getShop(user, workspaceId, shopId, query.has("market") ? { market: query.get("market") } : {}));
  } catch (error) { return workspaceApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, shopId } = await context.params;
    return privateJson({ result: await getShopChecklistService().initialize(user, workspaceId, shopId, await readJson(request)) });
  } catch (error) { return workspaceApiError(error); }
}
