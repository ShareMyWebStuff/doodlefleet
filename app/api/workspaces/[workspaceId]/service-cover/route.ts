import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getServiceCoverService } from "@/lib/service-workload/cover-runtime";
import { serviceCoverApiError } from "@/lib/service-workload/cover-http";
type Context={params:Promise<{workspaceId:string}>};
export async function POST(request:Request,context:Context){try{const {user}=await requireSession(request.headers);requireSameOrigin(request);const {workspaceId}=await context.params;return artworkJson(await getServiceCoverService().create(user,workspaceId,await readJson(request,65_536)));}catch(error){return serviceCoverApiError(error);}}
export async function GET(request:Request,context:Context){try{const {user}=await requireSession(request.headers);const {workspaceId}=await context.params;return artworkJson(await getServiceCoverService().list(user,workspaceId,new URL(request.url).searchParams.get("engagementId")??""));}catch(error){return serviceCoverApiError(error);}}
