import { supplierFallbackRoute } from "@/lib/supplier-fallback/http";

type Context = { params: Promise<{ workspaceId: string; assessmentId: string }> };
export async function POST(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p, body) => service.verifyAssessment(actor, p.workspaceId, p.assessmentId, body), true);
}
