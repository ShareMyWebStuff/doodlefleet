import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkLink } from "@/components/artwork/presentation";
import { JobsRefresh } from "@/components/render-jobs/progress";
import { EtsyPublishingRetry, RefreshEtsyPublishing } from "@/components/etsy-publishing/forms";
import { EtsyPublishingEvidence, EtsyPublishingSummary } from "@/components/etsy-publishing/presentation";
import { getEtsyPublishingService } from "@/lib/etsy-publishing/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Etsy publishing progress | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; jobId: string }> };
async function PublishingJob({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, jobId } = await params;
  const data = await (async () => { try { return await getEtsyPublishingService().get(user, workspaceId, jobId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/publishing`} prefetch={false} className={artworkLink}>Back to the Etsy publishing queue</Link><h1 className="mt-4 text-3xl font-semibold [overflow-wrap:anywhere]">Publishing: {data.job.title}</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-2 break-all text-xs text-muted-foreground">Job ID: {jobId}</p><JobsRefresh enabled={["queued", "running"].includes(data.job.status)} /><div className="mt-4"><RefreshEtsyPublishing /></div><EtsyPublishingSummary job={data.job} workspaceId={workspaceId} /><EtsyPublishingRetry key={`${jobId}:${data.job.attemptCount}:${data.job.updatedAt}`} workspaceId={workspaceId} job={data.job} /><EtsyPublishingEvidence job={data.job} /></main>;
}
export default function PublishingJobPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading saved publishing progress…</p>}><PublishingJob {...props} /></Suspense>; }
