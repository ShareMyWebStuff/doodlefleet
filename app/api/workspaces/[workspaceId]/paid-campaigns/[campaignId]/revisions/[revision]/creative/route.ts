import { requireSession } from "@/lib/auth/session";
import { artworkFileResponse } from "@/lib/artwork/http";
import { getPaidCampaignService } from "@/lib/paid-campaigns/runtime";
import { paidCampaignApiError } from "@/lib/paid-campaigns/http";
type Context={params:Promise<{workspaceId:string;campaignId:string;revision:string}>};
export async function GET(request:Request,context:Context){try{const {user}=await requireSession(request.headers);const {workspaceId,campaignId,revision}=await context.params;return artworkFileResponse(await getPaidCampaignService().downloadCreative(user,workspaceId,campaignId,Number(revision)),new URL(request.url).searchParams.get("download")==="1");}catch(error){return paidCampaignApiError(error);}}
