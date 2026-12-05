import { supplierFallbackRoute } from "@/lib/supplier-fallback/http";

type Context = { params: Promise<{ workspaceId: string }> };
export async function POST(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p, body) => service.createAssessment(actor, p.workspaceId, body), true);
}
