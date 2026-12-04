import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getServiceCoverService } from "@/lib/service-workload/cover-runtime";
import { serviceCoverApiError } from "@/lib/service-workload/cover-http";
type Context={params:Promise<{workspaceId:string;coverId:string}>};
export async function GET(request:Request,context:Context){try{const {user}=await requireSession(request.headers);const {workspaceId,coverId}=await context.params;return artworkJson(await getServiceCoverService().get(user,workspaceId,new URL(request.url).searchParams.get("engagementId")??"",coverId));}catch(error){return serviceCoverApiError(error);}}
