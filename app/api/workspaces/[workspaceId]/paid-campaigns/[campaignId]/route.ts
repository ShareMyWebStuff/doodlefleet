import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getPaidCampaignService } from "@/lib/paid-campaigns/runtime";
import { paidCampaignApiError } from "@/lib/paid-campaigns/http";
type Context = { params: Promise<{ workspaceId: string; campaignId: string }> };
export async function GET(request: Request, context: Context) { try { const {user}=await requireSession(request.headers); const {workspaceId,campaignId}=await context.params; const query=new URL(request.url).searchParams; const revision=query.has("revision") ? Number(query.get("revision")) : undefined; return artworkJson(await getPaidCampaignService().get(user,workspaceId,campaignId,revision,{startDate:query.get("startDate")??undefined,endDate:query.get("endDate")??undefined,cutoff:query.get("cutoff")??undefined})); } catch(error) { return paidCampaignApiError(error); } }
export async function PUT(request: Request, context: Context) { try { const {user}=await requireSession(request.headers); requireSameOrigin(request); const {workspaceId,campaignId}=await context.params; return artworkJson(await getPaidCampaignService().save(user,workspaceId,campaignId,await readJson(request,65_536))); } catch(error) { return paidCampaignApiError(error); } }
