import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PaidCampaignPage } from "@/components/paid-campaigns/presentation";
import { getPaidCampaignService } from "@/lib/paid-campaigns/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Advertising plan and report | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{workspaceId:string;campaignId:string}>; searchParams: Promise<Record<string,string|string[]|undefined>> };
async function Content({params,searchParams}:Props) { const {user}=await requireWorkspacePageSession(),{workspaceId,campaignId}=await params,query=await searchParams;
 const scalar=(name:string)=>typeof query[name]==="string" ? query[name] as string : undefined;
 if(Object.values(query).some(Array.isArray))notFound(); const revision=scalar("revision")===undefined?undefined:Number(scalar("revision")); if(revision!==undefined&&(!Number.isSafeInteger(revision)||revision<1))notFound();
 const data=await(async()=>{try{return await getPaidCampaignService().get(user,workspaceId,campaignId,revision,{startDate:scalar("startDate"),endDate:scalar("endDate"),cutoff:scalar("cutoff")});}catch(error){if(error instanceof WorkspaceAccessError&&[400,403,404].includes(error.status))notFound();throw error;}})(); return <PaidCampaignPage data={data} deskReturnTo={scalar("deskReturnTo")}/>;
}
export default function Page(props:Props) { return <Suspense fallback={<p role="status" className="p-6">Loading paid campaign and reporting evidence...</p>}><Content {...props}/></Suspense>; }
