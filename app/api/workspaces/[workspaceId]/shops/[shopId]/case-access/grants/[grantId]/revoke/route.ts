import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { customerCaseApiError } from "@/lib/customer-cases/http";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";

type Context = { params: Promise<{ workspaceId: string; shopId: string; grantId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, shopId, grantId } = await context.params;
    const input = await readJson(request, 32_768);
    return artworkJson(await getCustomerCaseService().revoke(user, workspaceId, shopId, { ...(input && typeof input === "object" && !Array.isArray(input) ? input : {}), grantId }));
  } catch (error) { return customerCaseApiError(error); }
}

