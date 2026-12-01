import { requireSession } from "@/lib/auth/session";
import { privateJson } from "@/lib/data/http";
import { workspaceApiError } from "@/lib/workspaces/http";
import { getShopChecklistService } from "@/lib/workspaces/shop-checklist-runtime";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  try {
    const { user } = await requireSession(request.headers);
    return privateJson(await getShopChecklistService().list(user, (await context.params).workspaceId));
  } catch (error) { return workspaceApiError(error); }
}
