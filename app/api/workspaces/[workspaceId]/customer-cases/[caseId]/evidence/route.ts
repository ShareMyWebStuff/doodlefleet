import { requireSession } from "@/lib/auth/session";
import { requireSameOrigin } from "@/lib/data/http";
import { artworkJson } from "@/lib/artwork/http";
import { supplierPhotoForm } from "@/lib/suppliers/http";
import { CASE_EVIDENCE_MAX_BYTES } from "@/lib/customer-cases/evidence";
import { getCustomerCaseEvidenceService } from "@/lib/customer-cases/evidence-runtime";
import { customerCaseApiError } from "@/lib/customer-cases/http";
type Context = { params: Promise<{ workspaceId: string; caseId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request);
    const { workspaceId, caseId } = await context.params;
    const service = getCustomerCaseEvidenceService();
    await service.authorizeUpload(user, workspaceId, caseId);
    return artworkJson(await service.upload(user, workspaceId, caseId, await supplierPhotoForm(request, CASE_EVIDENCE_MAX_BYTES)), 201);
  } catch (error) { return customerCaseApiError(error); }
}

