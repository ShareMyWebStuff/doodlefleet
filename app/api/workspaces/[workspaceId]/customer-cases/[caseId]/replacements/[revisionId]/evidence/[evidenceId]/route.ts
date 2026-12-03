import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { getCustomerCaseEvidenceService } from "@/lib/customer-cases/evidence-runtime";
import { customerCaseApiError } from "@/lib/customer-cases/http";
type Context = { params: Promise<{ workspaceId: string; caseId: string; revisionId: string; evidenceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId, caseId, revisionId, evidenceId } = await context.params;
    const file = await getCustomerCaseEvidenceService().downloadForProposal(user, workspaceId, caseId, revisionId, evidenceId);
    const response = artworkFileResponse(file, new URL(request.url).searchParams.get("download") === "1");
    response.headers.set("X-Content-SHA256", file.sha256);
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    return response;
  } catch (error) { return customerCaseApiError(error); }
}

