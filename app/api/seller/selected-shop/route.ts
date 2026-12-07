import { requireSession } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { authOrigin } from "@/lib/env";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireSelectableShop, shopPreferenceCookie } from "@/lib/shops/navigation";

export async function POST(request: Request) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const input = await readJson(request, 2048);
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).sort().join(",") !== "shopId,workspaceId") throw new WorkspaceAccessError(400, "Choose one shop in its workspace.");
    const fields = input as Record<string, unknown>;
    const shop = await requireSelectableShop(getDatabase(), user, fields.workspaceId, fields.shopId);
    const response = privateJson({ href: shop.href });
    response.headers.set("Set-Cookie", shopPreferenceCookie(user.id, shop, authOrigin().startsWith("https:")));
    return response;
  } catch (error) { return workspaceApiError(error); }
}
