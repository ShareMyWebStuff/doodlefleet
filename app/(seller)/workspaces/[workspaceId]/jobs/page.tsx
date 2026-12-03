import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { JobsRefresh } from "@/components/render-jobs/progress";
import { getRenderJobService } from "@/lib/render-jobs/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Jobs and alerts | PeppyPress", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Jobs({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams;
  if (Array.isArray(query.page)) notFound(); const page = query.page ?? "1";
  const { data, workspaces } = await (async () => { try { return { data: await getRenderJobService().list(user, workspaceId, { page }), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const path = `/workspaces/${workspaceId}/jobs`;
  const active = data.records.some((job) => job.counts.queued + job.counts.running > 0);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><p className="text-sm font-medium text-primary">Work</p><h1 className="mt-2 text-3xl font-semibold">Jobs and alerts</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Follow private artwork, print and scene renders and retry items that need attention. Processing continues outside the browser.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="jobs" /><Link href={`/workspaces/${workspaceId}/artwork`} prefetch={false} className={artworkLink}>Open Artwork to generate previews</Link><Link href={`/workspaces/${workspaceId}/scene-images`} prefetch={false} className={artworkLink + " ml-5 inline-block"}>Open Scene images</Link>{data.access.role === "owner" && <Link href={`/workspaces/${workspaceId}/publishing`} prefetch={false} className={artworkLink + " ml-5 inline-block"}>Etsy publishing queue</Link>}{data.access.role === "owner" && <Link href={`/workspaces/${workspaceId}/orders`} prefetch={false} className={artworkLink + " ml-5 inline-block"}>All orders and receipt reconciliation</Link>}<JobsRefresh enabled={active} />
    <section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">{data.total} {data.total === 1 ? "job" : "jobs"}</h2>{data.records.length ? <ul className="mt-3 divide-y">{data.records.map((job) => <li key={job.id} className="grid gap-3 py-4 sm:grid-cols-3"><div><Link href={`${path}/${job.id}`} prefetch={false} className={artworkLink}>Render job · {job.counts.total} {job.counts.total === 1 ? "item" : "items"}</Link><p className="text-xs text-muted-foreground"><ArtworkTime value={job.createdAt} /></p></div><div className="text-sm"><p className="font-medium">{job.counts.completed} of {job.counts.total} completed</p><p className="mt-2 capitalize">{job.status}</p></div><div className="text-sm"><p>Requested by {job.requester.name}</p>{job.counts.failed > 0 && <p className="mt-2 text-destructive">{job.counts.failed} failed · open job to retry</p>}<p className="mt-2 text-muted-foreground">{job.counts.queued} queued · {job.counts.running} running</p></div></li>)}</ul> : <p className="mt-4 text-muted-foreground">No render jobs yet. Open Studio to prepare an artwork preview, print file or scene image.</p>}<nav aria-label="Jobs pages" className="mt-4 flex flex-wrap gap-5">{data.page > 1 && <Link href={`${path}?page=${data.page - 1}`} prefetch={false} className={artworkLink}>Previous page</Link>}{data.page * data.pageSize < data.total && <Link href={`${path}?page=${data.page + 1}`} prefetch={false} className={artworkLink}>Next page</Link>}</nav></section>
  </main>;
}
export default function JobsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading Jobs and alerts…</p>}><Jobs {...props} /></Suspense>; }
