import { supplierFallbackRoute } from "@/lib/supplier-fallback/http";

type Context = { params: Promise<{ workspaceId: string; disruptionId: string }> };
export async function POST(request: Request, context: Context) {
  return supplierFallbackRoute(request, context, (service, actor, p, body) => service.resolveDisruption(actor, p.workspaceId, p.disruptionId, body), true);
}
