import { Suspense } from "react";
import { getServiceWorkloadService } from "@/lib/service-workload/runtime";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { WorkloadIndex } from "@/components/service-workload/presentation";
export const metadata={title:"Workload, cover and playbooks | DoodleFleet",robots:{index:false,follow:false}};
async function Content(){const {user}=await requireWorkspacePageSession();const data=await getServiceWorkloadService().list(user);return <WorkloadIndex data={data}/>;}
export default function Page(){return <Suspense fallback={<p role="status" className="p-6">Loading authorised service work...</p>}><Content/></Suspense>;}
