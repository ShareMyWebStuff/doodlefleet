import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkLink } from "@/components/artwork/presentation";
import { RenderJobProgress } from "@/components/render-jobs/progress";
import { getRenderJobService } from "@/lib/render-jobs/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Preview job | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; jobId: string }> };
async function Job({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, jobId } = await params;
  const data = await (async () => { try { return await getRenderJobService().get(user, workspaceId, jobId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const revision = JSON.stringify(data.items.map((item) => [item.id, item.status, item.attempts, item.completedAt]));
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/jobs`} prefetch={false} className={artworkLink}>Back to Jobs and alerts</Link><p className="mt-4 text-sm font-medium text-primary">Work · Jobs and alerts</p><h1 className="mt-2 text-3xl font-semibold">{data.items.some((item) => item.kind === "scene") ? "Scene render job" : data.items.some((item) => item.kind?.startsWith("print-")) ? "Print render job" : "Artwork preview job"}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">Job ID: {data.job.id}</p><RenderJobProgress key={workspaceId + ":" + jobId + ":" + revision} workspaceId={workspaceId} initial={data} /></main>;
}
export default function JobPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading preview job…</p>}><Job {...props} /></Suspense>; }
