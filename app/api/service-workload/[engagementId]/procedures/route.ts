import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getServiceWorkloadService } from "@/lib/service-workload/runtime";
import { serviceWorkloadApiError } from "@/lib/service-workload/http";
type Context={params:Promise<{engagementId:string;}>};
export async function POST(request:Request,context:Context){try{const {user}=await requireSession(request.headers);requireSameOrigin(request);const {engagementId}=await context.params;return artworkJson(await getServiceWorkloadService().createProcedure(user,engagementId,await readJson(request,65_536)));}catch(error){return serviceWorkloadApiError(error);}}
