import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getPaidCampaignService } from "@/lib/paid-campaigns/runtime";
import { paidCampaignApiError } from "@/lib/paid-campaigns/http";
type Context = { params: Promise<{ workspaceId: string; campaignId: string }> };
export async function GET(request: Request, context: Context) { try { const {user}=await requireSession(request.headers); const {workspaceId,campaignId}=await context.params; const query=new URL(request.url).searchParams; return artworkJson(await getPaidCampaignService().report(user,workspaceId,campaignId,{startDate:query.get("startDate")??undefined,endDate:query.get("endDate")??undefined,cutoff:query.get("cutoff")??undefined})); } catch(error) { return paidCampaignApiError(error); } }
