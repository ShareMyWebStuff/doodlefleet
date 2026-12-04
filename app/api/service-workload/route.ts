import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getServiceWorkloadService } from "@/lib/service-workload/runtime";
import { serviceWorkloadApiError } from "@/lib/service-workload/http";
export async function GET(request:Request){try{const {user}=await requireSession(request.headers);return artworkJson(await getServiceWorkloadService().list(user));}catch(error){return serviceWorkloadApiError(error);}}
