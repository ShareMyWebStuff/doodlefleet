import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkLink } from "@/components/artwork/presentation";
import { SceneReview } from "@/components/scenes/review";
import { getSceneService } from "@/lib/scenes/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Review scene image | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; batchId: string; revisionId: string }> };
async function Review({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, batchId, revisionId } = await params;
  const data = await (async () => { try { return await getSceneService().get(user, workspaceId, batchId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const image = data.images.find((entry) => entry.history.some((revision) => revision.id === revisionId)); if (!image) notFound(); const revision = image.history.find((entry) => entry.id === revisionId)!;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/scene-images/${batchId}`} prefetch={false} className={artworkLink}>Back to the ordered scene batch</Link><p className="mt-4 text-sm font-medium text-primary">Studio · Scene image review</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{revision.template.name}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><SceneReview key={`${revisionId}:${revision.result?.sha256 ?? "pending"}:${revision.decision?.id ?? ""}:${image.currentRevision}`} workspaceId={workspaceId} initial={data} imageId={image.id} revisionId={revisionId} /></main>;
}
export default function ReviewPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading private scene review…</p>}><Review {...props} /></Suspense>; }
