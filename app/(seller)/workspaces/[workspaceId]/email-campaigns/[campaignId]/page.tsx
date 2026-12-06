import { Suspense } from "react";
import { notFound } from "next/navigation";
import { EmailCampaignPage } from "@/components/marketing-email/presentation";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Email review and delivery | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; campaignId: string }>; searchParams: Promise<{ revision?: string | string[] }> };
async function Content({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, campaignId } = await params; const query = await searchParams;
  const revision = query.revision === undefined ? undefined : Number(query.revision); if (Array.isArray(query.revision) || revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1)) notFound();
  const result = await (async () => { try { const service = getMarketingEmailService(), data = await service.getCampaign(user, workspaceId, campaignId, revision); const audiences = data.access.role === "reviewer" ? [data.audience] : (await service.list(user, workspaceId)).audiences; return { data, audiences }; } catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <EmailCampaignPage data={result.data} audiences={result.audiences} />;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading saved email revision...</p>}><Content {...props} /></Suspense>; }
