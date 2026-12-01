import { requireSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin } from "@/lib/data/http";
import { getDatabase } from "@/lib/db";
import { workspaceApiError } from "@/lib/workspaces/http";
import { createShopRepository } from "@/lib/workspaces/shops";

type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    return privateJson({ records: await createShopRepository(getDatabase()).list(user, (await context.params).workspaceId) });
  } catch (error) { return workspaceApiError(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const record = await createShopRepository(getDatabase()).create(user, (await context.params).workspaceId, await readJson(request));
    return privateJson({ record }, 201);
  } catch (error) { return workspaceApiError(error); }
}
