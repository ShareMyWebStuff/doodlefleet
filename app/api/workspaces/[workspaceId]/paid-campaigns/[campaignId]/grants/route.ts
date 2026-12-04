import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getPaidCampaignService } from "@/lib/paid-campaigns/runtime";
import { paidCampaignApiError } from "@/lib/paid-campaigns/http";
type Context = { params: Promise<{ workspaceId: string; campaignId: string }> };
export async function POST(request: Request, context: Context) { try { const { user }=await requireSession(request.headers); requireSameOrigin(request); const {workspaceId,campaignId}=await context.params; return artworkJson(await getPaidCampaignService().grant(user,workspaceId,campaignId,await readJson(request,65_536))); } catch(error) { return paidCampaignApiError(error); } }
export async function DELETE(request: Request, context: Context) { try { const {user}=await requireSession(request.headers); requireSameOrigin(request); const {workspaceId,campaignId}=await context.params; return artworkJson(await getPaidCampaignService().revokeGrant(user,workspaceId,campaignId,await readJson(request,65_536))); } catch(error) { return paidCampaignApiError(error); } }
