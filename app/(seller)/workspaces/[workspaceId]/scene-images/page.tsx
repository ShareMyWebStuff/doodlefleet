import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { JobsRefresh } from "@/components/render-jobs/progress";
import { SceneQueueForm } from "@/components/scenes/selection";
import { getSceneService } from "@/lib/scenes/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Scene images | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Scenes({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams; if (Array.isArray(query.page)) notFound(); const page = query.page ?? "1";
  const { data, options, workspaces } = await (async () => { try {
    const service = getSceneService(); const data = await service.list(user, workspaceId, { page }); const options = await service.options(user, workspaceId); const workspaces = await listAccessibleWorkspaces(getDatabase(), user); return { data, options, workspaces };
  } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const path = `/workspaces/${workspaceId}/scene-images`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><p className="text-sm font-medium text-primary">Studio</p><h1 className="mt-2 text-3xl font-semibold">Scene images</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Place approved print files in saved room scenes, inspect the rendered images and keep an independent decision for each one.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="scene-images" />
    <section aria-labelledby="saved-scenes-heading"><h2 id="saved-scenes-heading" className="text-2xl font-semibold">Saved scene batches</h2><p className="mt-3 text-sm">{data.total} {data.total === 1 ? "batch" : "batches"} · newest first</p><JobsRefresh enabled={data.records.some((record) => record.counts.queued + record.counts.running > 0)} /><ul className="mt-4 grid gap-5 sm:grid-cols-2">{data.records.map((record) => <li key={record.id} className={artworkCard + " min-w-0"}><h3 className="text-xl font-semibold [overflow-wrap:anywhere]"><Link href={`${path}/${record.id}`} prefetch={false} className={artworkLink}>{record.name}</Link></h3><p className="mt-3 text-sm">{record.counts.completed} of {record.counts.total} rendered · {record.counts.approved} approved · {record.counts.awaitingReview} awaiting review</p><p className="mt-2 text-sm">{record.counts.failed} failed · {record.counts.rejected} rejected</p><p className="mt-3 text-xs text-muted-foreground">Created by {record.creatorName} · <ArtworkTime value={record.createdAt} /></p></li>)}</ul>{!data.records.length && <p className={artworkCard + " mt-4"}>No scene images yet. Choose an approved print and a saved room template below.</p>}<nav aria-label="Scene batch pages" className="mt-5 flex gap-5">{data.page > 1 && <Link href={`${path}?page=${data.page - 1}`} prefetch={false} className={artworkLink}>Previous page</Link>}{data.page * data.pageSize < data.total && <Link href={`${path}?page=${data.page + 1}`} prefetch={false} className={artworkLink}>Next page</Link>}</nav></section>
    <SceneQueueForm key={workspaceId} workspaceId={workspaceId} options={options} />
  </main>;
}
export default function ScenePage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading private scene images…</p>}><Scenes {...props} /></Suspense>; }
