import { requireSellerSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin, sellerApiError } from "@/lib/data/http";
import { createResourceRepository, parseResourceName } from "@/lib/data/resources";
import { getDatabase } from "@/lib/db";

type Context = { params: Promise<{ resource: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const session = await requireSellerSession(request.headers);
    const resource = parseResourceName((await context.params).resource);
    const records = await createResourceRepository(getDatabase()).list(session.user, resource);
    return privateJson({ records });
  } catch (error) {
    return sellerApiError(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const session = await requireSellerSession(request.headers);
    requireSameOrigin(request);
    const resource = parseResourceName((await context.params).resource);
    const input = await readJson(request);
    const record = await createResourceRepository(getDatabase()).create(session.user, resource, input);
    return privateJson({ record }, 201);
  } catch (error) {
    return sellerApiError(error);
  }
}
