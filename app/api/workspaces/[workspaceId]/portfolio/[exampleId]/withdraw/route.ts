import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { portfolioApiError } from "@/lib/portfolio/http";
import { invalidatePortfolioPublicCache } from "@/lib/portfolio/cache";
type Context = { params: Promise<{ workspaceId: string; exampleId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, exampleId } = await context.params;
    const input = await readJson(request, 65_536); const result = await getPortfolioService().withdraw(user, workspaceId, exampleId, input); invalidatePortfolioPublicCache(); return artworkJson(result);
  } catch (error) { return portfolioApiError(error); }
}
