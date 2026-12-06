import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getServiceWorkloadService } from "@/lib/service-workload/runtime";
import { getServiceCoverService } from "@/lib/service-workload/cover-runtime";
import { serviceCoverApiError } from "@/lib/service-workload/cover-http";
import { CoverPage } from "@/components/service-workload/cover-presentation";
export const metadata={title:"Service cover and handover | DoodleFleet",robots:{index:false,follow:false}};
type Props={params:Promise<{workspaceId:string}>;searchParams:Promise<{engagementId?:string|string[];cover?:string|string[]}>};
async function Content({params,searchParams}:Props){const {user}=await requireWorkspacePageSession(),{workspaceId}=await params,q=await searchParams;if(Array.isArray(q.engagementId)||Array.isArray(q.cover))notFound();const choices=(await getServiceWorkloadService().list(user)).engagements.filter(row=>row.workspaceId===workspaceId),engagementId=q.engagementId??(choices.length===1?choices[0].id:undefined);if(!engagementId)return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8"><h1 className="text-3xl font-semibold">Choose a service engagement</h1><ul className="mt-5 space-y-3">{choices.map(row=><li key={row.id}><Link href={`/workspaces/${workspaceId}/service-cover?engagementId=${encodeURIComponent(row.id)}`} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline">{row.workspaceName} ? {row.merchantName}</Link></li>)}</ul></main>;
const data=await(async()=>{try{return await getServiceCoverService().list(user,workspaceId,engagementId);}catch(error){const response=serviceCoverApiError(error);if([400,403,404].includes(response.status))notFound();throw error;}})();return <CoverPage data={data} selectedCoverId={q.cover}/>;}
export default function Page(props:Props){return <Suspense fallback={<p role="status" className="p-6">Loading scoped cover and handover...</p>}><Content {...props}/></Suspense>;}
