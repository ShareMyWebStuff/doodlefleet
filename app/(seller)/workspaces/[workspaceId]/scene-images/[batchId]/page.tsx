import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkLink } from "@/components/artwork/presentation";
import { SceneBatchProgress } from "@/components/scenes/batch";
import { getSceneService } from "@/lib/scenes/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Scene batch | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; batchId: string }> };
async function Batch({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, batchId } = await params;
  const { data, options } = await (async () => { try { const service = getSceneService(); const data = await service.get(user, workspaceId, batchId); const options = await service.options(user, workspaceId); return { data, options }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const revision = JSON.stringify(data.images.map((image) => [image.current.id, image.current.status, image.current.attempts, image.current.decision?.id]));
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/scene-images`} prefetch={false} className={artworkLink}>Back to Scene images</Link><p className="mt-4 text-sm font-medium text-primary">Studio · Scene images</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{data.batch.name}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><SceneBatchProgress key={batchId + ":" + revision} workspaceId={workspaceId} initial={data} options={options} /></main>;
}
export default function BatchPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading saved scene batch…</p>}><Batch {...props} /></Suspense>; }
