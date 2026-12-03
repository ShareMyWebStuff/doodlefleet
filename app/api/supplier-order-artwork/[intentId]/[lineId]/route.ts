import { artworkFileResponse } from "@/lib/artwork/http";
import { getSupplierArtworkDelivery } from "@/lib/supplier-orders/runtime";
import { supplierOrderApiError } from "@/lib/supplier-orders/http";
type Context = { params: Promise<{ intentId: string; lineId: string }> };
async function serve(request: Request, context: Context) {
  const { intentId, lineId } = await context.params;
  const file = await getSupplierArtworkDelivery().file(intentId, lineId, new URL(request.url).searchParams.get("token"));
  const response = artworkFileResponse(file, false);
  response.headers.set("X-Content-SHA256", file.sha256);
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return response;
}
export async function GET(request: Request, context: Context) { try { return await serve(request, context); } catch (error) { return supplierOrderApiError(error); } }
export async function HEAD(request: Request, context: Context) { try { const response = await serve(request, context); return new Response(null, { status: response.status, headers: response.headers }); } catch (error) { const response = supplierOrderApiError(error); return new Response(null, { status: response.status, headers: response.headers }); } }
