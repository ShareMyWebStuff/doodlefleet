import { supplierFallbackRoute } from "@/lib/supplier-fallback/http";

type Context = { params: Promise<{ workspaceId: string; assessmentId: string }> };
export async function GET(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p) => service.getAssessment(actor, p.workspaceId, p.assessmentId), false);
}
export async function PUT(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p, body) => service.saveAssessment(actor, p.workspaceId, p.assessmentId, body), true);
}
