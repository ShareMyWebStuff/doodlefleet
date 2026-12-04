import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { getBrandGuideService } from "@/lib/brand-guides/runtime";
import { brandGuideApiError } from "@/lib/brand-guides/http";
type Context = { params: Promise<{ workspaceId: string; versionId: string; assetVersionId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, versionId, assetVersionId } = await context.params;
    return artworkFileResponse(await getBrandGuideService().downloadAsset(user, workspaceId, versionId, assetVersionId), new URL(request.url).searchParams.get("download") === "1");
  } catch (error) { return brandGuideApiError(error); }
}
