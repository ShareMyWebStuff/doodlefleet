import { supplierFallbackRoute } from "@/lib/supplier-fallback/http";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p) => service.list(actor, p.workspaceId), false);
}
