import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { ReceiptJobSummary } from "@/components/orders/presentation";
import { JobsRefresh } from "@/components/render-jobs/progress";
import { getEtsyReceiptService } from "@/lib/etsy-receipts/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Receipt reconciliation | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; jobId: string }> };
async function ReceiptJob({ params }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, jobId } = await params;
  const data = await (async () => { try { return await getEtsyReceiptService().job(user, workspaceId, jobId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const { job } = data;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/orders?shopId=${job.shopId}`} prefetch={false} className={artworkLink}>Back to orders for {job.shopName}</Link><h1 className="mt-4 text-3xl font-semibold">Receipt reconciliation</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><JobsRefresh enabled={["queued", "running"].includes(job.status)} /><div className="mt-5"><ReceiptJobSummary workspaceId={workspaceId} job={job} /></div><section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">Saved progress and recovery</h2><p className="mt-3 text-sm">The worker saves each receipt with its transaction lines before advancing this page checkpoint. Leaving the page does not stop processing. A retry resumes the saved work; it does not create another order for an existing receipt.</p><dl className="mt-5 space-y-3 text-sm">{job.mode === "window" && <div><dt className="font-semibold">Scan window</dt><dd className="mt-1"><ArtworkTime value={new Date(job.windowStart * 1000)} /> through <ArtworkTime value={new Date(job.windowEnd * 1000)} /></dd></div>}<div><dt className="font-semibold">Next saved page offset</dt><dd className="mt-1">{job.nextOffset}</dd></div><div><dt className="font-semibold">Attempts</dt><dd className="mt-1">{job.attemptCount}</dd></div>{job.completedAt && <div><dt className="font-semibold">Completed</dt><dd className="mt-1"><ArtworkTime value={job.completedAt} /></dd></div>}</dl><p className="mt-4 text-sm text-muted-foreground">A failed or incomplete scan does not advance the shop&apos;s last successful reconciliation. Temporary errors use bounded retries and Etsy&apos;s retry delay.</p></section></main>;
}
export default function ReceiptJobPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading saved receipt progress...</p>}><ReceiptJob {...props} /></Suspense>; }
