import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { customerCaseApiError } from "@/lib/customer-cases/http";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";

type Context = { params: Promise<{ workspaceId: string; caseId: string; revisionId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, caseId, revisionId } = await context.params;
    return artworkJson(await getCustomerCaseService().replacementReview(user, workspaceId, caseId, revisionId));
  } catch (error) { return customerCaseApiError(error); }
}

