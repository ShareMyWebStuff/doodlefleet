import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getServiceWorkloadService } from "@/lib/service-workload/runtime";
import { serviceWorkloadApiError } from "@/lib/service-workload/http";
import { workloadReportFilters } from "@/lib/service-workload/query";
type Context={params:Promise<{engagementId:string}>};
export async function GET(request:Request,context:Context){try{const {user}=await requireSession(request.headers);const {engagementId}=await context.params;const q=new URL(request.url).searchParams;const filters=workloadReportFilters(Object.fromEntries(q));return artworkJson(await getServiceWorkloadService().report(user,engagementId,filters));}catch(error){return serviceWorkloadApiError(error);}}
