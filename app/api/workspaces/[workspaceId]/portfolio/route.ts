import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { portfolioApiError } from "@/lib/portfolio/http";
type Context = { params: Promise<{ workspaceId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId } = await context.params;
    const input = await readJson(request, 65_536); const result = await getPortfolioService().create(user, workspaceId, input); return artworkJson(result);
  } catch (error) { return portfolioApiError(error); }
}
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers), { workspaceId } = await context.params; return artworkJson(await getPortfolioService().list(user, workspaceId)); } catch (error) { return portfolioApiError(error); }
}
