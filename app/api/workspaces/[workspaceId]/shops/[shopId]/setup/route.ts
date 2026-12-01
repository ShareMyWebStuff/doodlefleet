import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { executeShopSetupCommand } from "@/lib/workspaces/shop-setup-commands";
import { getShopSetupService } from "@/lib/workspaces/shop-setup-runtime";

type Context = { params: Promise<{ workspaceId: string; shopId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, shopId } = await context.params;
    const query = new URL(request.url).searchParams;
    return privateJson(await getShopSetupService().get(user, workspaceId, shopId, query.has("reviewsPage") ? { reviewsPage: Number(query.get("reviewsPage")) } : {}));
  } catch (error) { return workspaceApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, shopId } = await context.params;
    return privateJson({ result: await executeShopSetupCommand(user, workspaceId, shopId, await readJson(request, 262_144)) });
  } catch (error) { return workspaceApiError(error); }
}
