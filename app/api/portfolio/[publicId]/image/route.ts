import { connection } from "next/server";
import { getPortfolioService } from "@/lib/portfolio/runtime";
type Context = { params: Promise<{ publicId: string }> };
const headers = { "Cache-Control": "no-store, max-age=0", "CDN-Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" };
async function file(request: Request, context: Context, head: boolean) {
  try { await connection(); const { publicId } = await context.params, query = new URL(request.url).searchParams;
    if (query.getAll("publication").length !== 1) return new Response(null, { status: 404, headers });
    const display = await getPortfolioService().image(publicId, query.get("publication")!);
    return new Response(head ? null : new Uint8Array(display.bytes), { headers: { ...headers, "Content-Type": display.contentType, "Content-Length": String(display.bytes.length) } });
  } catch { return new Response(null, { status: 404, headers }); }
}
export function GET(request: Request, context: Context) { return file(request, context, false); }
export function HEAD(request: Request, context: Context) { return file(request, context, true); }
