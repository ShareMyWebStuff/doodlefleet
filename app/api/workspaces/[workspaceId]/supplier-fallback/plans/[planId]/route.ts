import { supplierFallbackRoute } from "@/lib/supplier-fallback/http";

type Context = { params: Promise<{ workspaceId: string; planId: string }> };
export async function GET(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p) => service.getPlan(actor, p.workspaceId, p.planId), false);
}
export async function PUT(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p, body) => service.savePlan(actor, p.workspaceId, p.planId, body), true);
}
