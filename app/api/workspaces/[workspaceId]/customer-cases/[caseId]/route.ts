import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { customerCaseApiError } from "@/lib/customer-cases/http";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";

type Context = { params: Promise<{ workspaceId: string; caseId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, caseId } = await context.params;
    return artworkJson(await getCustomerCaseService().detail(user, workspaceId, caseId));
  } catch (error) { return customerCaseApiError(error); }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId, caseId } = await context.params;
    const input = await readJson(request, 32_768);
    return artworkJson(await getCustomerCaseService().update(user, workspaceId, caseId, input));
  } catch (error) { return customerCaseApiError(error); }
}

