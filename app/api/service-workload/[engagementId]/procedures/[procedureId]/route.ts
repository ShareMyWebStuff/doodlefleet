import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getServiceWorkloadService } from "@/lib/service-workload/runtime";
import { serviceWorkloadApiError } from "@/lib/service-workload/http";
type Context={params:Promise<{engagementId:string;procedureId:string;}>};
export async function PUT(request:Request,context:Context){try{const {user}=await requireSession(request.headers);requireSameOrigin(request);const {engagementId,procedureId}=await context.params;return artworkJson(await getServiceWorkloadService().reviseProcedure(user,engagementId,procedureId,await readJson(request,65_536)));}catch(error){return serviceWorkloadApiError(error);}}
