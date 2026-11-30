import { requireSellerSession } from "@/lib/auth/session";
import { privateJson, readJson, requireSameOrigin, sellerApiError } from "@/lib/data/http";
import { createResourceRepository, parseResourceName } from "@/lib/data/resources";
import { getDatabase } from "@/lib/db";

type Context = { params: Promise<{ resource: string; id: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const session = await requireSellerSession(request.headers);
    const { resource, id } = await context.params;
    const record = await createResourceRepository(getDatabase()).get(session.user, parseResourceName(resource), id);
    return privateJson({ record });
  } catch (error) {
    return sellerApiError(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const session = await requireSellerSession(request.headers);
    requireSameOrigin(request);
    const { resource, id } = await context.params;
    const input = await readJson(request);
    const record = await createResourceRepository(getDatabase()).update(session.user, parseResourceName(resource), id, input);
    return privateJson({ record });
  } catch (error) {
    return sellerApiError(error);
  }
}

export async function DELETE(request: Request, context: Context) {
  try {
    const session = await requireSellerSession(request.headers);
    requireSameOrigin(request);
    const { resource, id } = await context.params;
    await createResourceRepository(getDatabase()).delete(session.user, parseResourceName(resource), id);
    return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return sellerApiError(error);
  }
}
