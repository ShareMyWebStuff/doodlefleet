import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkCard, artworkLink, ArtworkTime } from "@/components/artwork/presentation";
import { JobsRefresh } from "@/components/render-jobs/progress";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { getEtsyPublishingService } from "@/lib/etsy-publishing/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Etsy publishing queue | PeppyPress", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Publishing({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const { data, workspaces } = await (async () => { try { return { data: await getEtsyPublishingService().list(user, workspaceId), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/jobs`} prefetch={false} className={artworkLink}>Back to Jobs and alerts</Link><h1 className="mt-4 text-3xl font-semibold">Etsy publishing queue</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="publishing" /><Link href={`/workspaces/${workspaceId}/listings`} prefetch={false} className={artworkLink}>Your listings</Link><Link href={`/workspaces/${workspaceId}/sync-conflicts`} prefetch={false} className={artworkLink + " ml-5 inline-block"}>Sync conflicts</Link><Link href={`/workspaces/${workspaceId}/launch-checklists`} prefetch={false} className={artworkLink + " ml-5 inline-block"}>Launch checklist</Link><JobsRefresh enabled={data.jobs.some((job) => ["queued", "running"].includes(job.status))} /><section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">Saved publishing jobs</h2>{data.jobs.length ? <ul className="mt-4 divide-y">{data.jobs.map((job) => <li key={job.id} className="grid min-w-0 gap-3 py-4 sm:grid-cols-3"><div className="min-w-0"><Link href={`/workspaces/${workspaceId}/publishing/${job.id}`} prefetch={false} className={artworkLink + " [overflow-wrap:anywhere]"}>{job.title}</Link><p className="mt-2 text-sm [overflow-wrap:anywhere]">{job.shopName} · Approved revision {job.approvalRevision}</p></div><div className="text-sm"><p className="font-semibold">{job.status === "published" ? "Etsy-confirmed live" : job.status.replaceAll("_", " ")}</p><p className="mt-2">{job.externalListingId ? `Etsy listing ${job.externalListingId}` : (job.errorKind === "outcome_unknown" || job.phase === "reconciling") ? "Remote outcome needs checking" : "No Etsy ID recorded"}</p></div><div className="text-sm"><ArtworkTime value={job.createdAt} />{job.verifiedAt && <p className="mt-2">Confirmed live: <ArtworkTime value={job.verifiedAt} /></p>}{job.lastError && <p className="mt-2 [overflow-wrap:anywhere]">{job.lastError}</p>}</div></li>)}</ul> : <p className="mt-4 text-muted-foreground">No publishing jobs yet. Open a signed-off listing and choose Publish to Etsy.</p>}</section></main>;
}
export default function PublishingPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the publishing queue…</p>}><Publishing {...props} /></Suspense>; }
