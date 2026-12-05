import { supplierFallbackRoute } from "@/lib/supplier-fallback/http";

type Context = { params: Promise<{ workspaceId: string; orderId: string }> };
export async function POST(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p, body) => service.recordOriginalOutcome(actor, p.workspaceId, p.orderId, body), true);
}
