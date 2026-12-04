import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { marketingEmailApiError } from "@/lib/marketing-email/http";

type Context = { params: Promise<{ workspaceId: string; campaignId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, campaignId } = await context.params; const rawRevision = new URL(request.url).searchParams.get("revision"); const revision = rawRevision === null ? undefined : Number(rawRevision);
    return artworkJson(await getMarketingEmailService().getCampaign(user, workspaceId, campaignId, revision));
  } catch (error) { return marketingEmailApiError(error); }
}
export async function PUT(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); requireSameOrigin(request); const { workspaceId, campaignId } = await context.params;
    return artworkJson(await getMarketingEmailService().saveCampaign(user, workspaceId, campaignId, await readJson(request, 65_536)));
  } catch (error) { return marketingEmailApiError(error); }
}
