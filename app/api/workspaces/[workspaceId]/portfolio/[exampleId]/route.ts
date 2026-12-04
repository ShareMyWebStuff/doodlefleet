import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { portfolioApiError } from "@/lib/portfolio/http";
type Context = { params: Promise<{ workspaceId: string; exampleId: string }> };
export async function PATCH(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, exampleId } = await context.params;
    const input = await readJson(request, 65_536); const result = await getPortfolioService().save(user, workspaceId, exampleId, input); return artworkJson(result);
  } catch (error) { return portfolioApiError(error); }
}
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers), { workspaceId, exampleId } = await context.params;
    const query = new URL(request.url).searchParams;
    if (query.getAll("version").length > 1) return artworkJson({ error: "Choose one exact version." }, 400);
    return artworkJson(await getPortfolioService().get(user, workspaceId, exampleId, query.has("version") ? { version: Number(query.get("version")) } : {}));
  } catch (error) { return portfolioApiError(error); }
}
