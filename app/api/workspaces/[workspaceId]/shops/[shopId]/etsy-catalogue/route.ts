import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { etsyImportApiError } from "@/lib/etsy-imports/http";
import { getEtsyCatalogueService } from "@/lib/etsy-imports/catalogue-runtime";
import { importFields, EtsyImportValidationError } from "@/lib/etsy-imports/policy";

type Context = { params: Promise<{ workspaceId: string; shopId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers), { workspaceId, shopId } = await context.params;
    const query = new URL(request.url).searchParams;
    if (["q", "state", "page"].some((key) => query.getAll(key).length > 1)) throw new EtsyImportValidationError("filters", "Provide each catalogue filter once.");
    return artworkJson(await getEtsyCatalogueService().get(user, workspaceId, shopId, Object.fromEntries(query)));
  } catch (error) { return etsyImportApiError(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers); requireSameOrigin(request);
    const { workspaceId, shopId } = await context.params, input = importFields(await readJson(request), ["action", "requestKey"]), service = getEtsyCatalogueService();
    if (input.action === "ensure") return artworkJson(await service.ensure(user, workspaceId, shopId));
    if (input.action === "run") return artworkJson(await service.run(user, workspaceId, shopId));
    if (input.action === "retry") return artworkJson(await service.retry(user, workspaceId, shopId));
    if (input.action === "refresh") return artworkJson(await service.refresh(user, workspaceId, shopId, { requestKey: input.requestKey }));
    throw new EtsyImportValidationError("action", "Choose a supported Etsy catalogue action.");
  } catch (error) { return etsyImportApiError(error); }
}
