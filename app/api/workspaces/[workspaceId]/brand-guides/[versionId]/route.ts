import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getBrandGuideService } from "@/lib/brand-guides/runtime";
import { brandGuideApiError } from "@/lib/brand-guides/http";

type Context = { params: Promise<{ workspaceId: string; versionId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, versionId } = await context.params;
    return artworkJson(await getBrandGuideService().get(user, workspaceId, versionId));
  } catch (error) { return brandGuideApiError(error); }
}
