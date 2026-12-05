import { supplierFallbackRoute } from "@/lib/supplier-fallback/http";

type Context = { params: Promise<{ workspaceId: string; orderId: string }> };
export async function GET(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p) => service.orderPreview(actor, p.workspaceId, p.orderId), false);
}
