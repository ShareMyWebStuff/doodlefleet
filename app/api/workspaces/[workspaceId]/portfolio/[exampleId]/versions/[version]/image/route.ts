import { requireSession } from "@/lib/auth/session";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { portfolioApiError } from "@/lib/portfolio/http";
type Context = { params: Promise<{ workspaceId: string; exampleId: string; version: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers), { workspaceId, exampleId, version } = await context.params;
    const file = await getPortfolioService().privateImage(user, workspaceId, exampleId, Number(version));
    return new Response(new Uint8Array(file.bytes), { headers: { "Content-Type": file.contentType, "Content-Length": String(file.bytes.length), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", Vary: "Cookie" } });
  } catch (error) { return portfolioApiError(error); }
}
