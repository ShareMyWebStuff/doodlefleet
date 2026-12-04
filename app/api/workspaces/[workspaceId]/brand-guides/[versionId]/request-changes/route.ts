import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getBrandGuideService } from "@/lib/brand-guides/runtime";
import { brandGuideApiError } from "@/lib/brand-guides/http";

type Context = { params: Promise<{ workspaceId: string; versionId: string }> };
export async function POST(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, versionId } = await context.params;
    return artworkJson(await getBrandGuideService().requestChanges(user, workspaceId, versionId, await readJson(request, 65_536)));
  } catch (error) { return brandGuideApiError(error); }
}
