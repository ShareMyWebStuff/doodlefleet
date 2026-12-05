import { supplierFallbackRoute } from "@/lib/supplier-fallback/http";

type Context = { params: Promise<{ workspaceId: string; planId: string }> };
export async function POST(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p, body) => service.recordTrial(actor, p.workspaceId, p.planId, body), true);
}
