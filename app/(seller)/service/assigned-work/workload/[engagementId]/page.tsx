import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getServiceWorkloadService } from "@/lib/service-workload/runtime";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { WorkloadPage } from "@/components/service-workload/presentation";
import { workloadReportFilters } from "@/lib/service-workload/query";
import { serviceWorkloadApiError } from "@/lib/service-workload/http";
export const metadata={title:"Merchant workload and playbooks | DoodleFleet",robots:{index:false,follow:false}};
type Props={params:Promise<{engagementId:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>};
async function Content({params,searchParams}:Props){const {user}=await requireWorkspacePageSession(),{engagementId}=await params,q=await searchParams;const scalar=(name:string)=>typeof q[name]==="string"?q[name] as string:undefined;
const data=await(async()=>{try{return await getServiceWorkloadService().get(user,engagementId,workloadReportFilters(q));}catch(error){const response=serviceWorkloadApiError(error);if([400,403,404].includes(response.status))notFound();throw error;}})();return <WorkloadPage data={data} deskReturnTo={scalar("deskReturnTo")}/>;}
export default function Page(props:Props){return <Suspense fallback={<p role="status" className="p-6">Loading merchant workload and procedures...</p>}><Content {...props}/></Suspense>;}
