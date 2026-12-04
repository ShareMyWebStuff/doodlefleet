import { connection } from "next/server";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { portfolioApiError } from "@/lib/portfolio/http";
export async function GET(request: Request) {
  try { await connection(); const params = new URL(request.url).searchParams;
    if (params.getAll("service").length > 1) return Response.json({ error: "Choose one service." }, { status: 400, headers: { "Cache-Control": "no-store" } });
    return Response.json({ examples: await getPortfolioService().listPublished(params.get("service") ?? undefined) }, { headers: { "Cache-Control": "no-store, max-age=0", "CDN-Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return portfolioApiError(error); }
}
