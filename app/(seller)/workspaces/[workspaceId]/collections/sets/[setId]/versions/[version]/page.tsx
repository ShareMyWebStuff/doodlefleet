import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { SetComponentsPreview } from "@/components/collections/components-preview";
import { CheckSetEligibility } from "@/components/collections/set-actions";
import { getCollectionService } from "@/lib/collections/runtime";
import { collectionPageData } from "@/lib/collections/pages";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Retained set version | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; setId: string; version: string }> };
async function SetVersion({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, setId, version } = await params; if (!/^\d+$/u.test(version)) notFound();
  const data = await collectionPageData(() => getCollectionService().getSet(user, workspaceId, setId)); const saved = data.versions.find((item) => item.number === Number(version)); if (!saved) notFound();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/collections/sets/${setId}`} prefetch={false} className={artworkLink}>Open current set</Link><h1 className="mt-4 text-3xl font-semibold [overflow-wrap:anywhere]">{saved.name} · Version {saved.number}</h1><p className="mt-3 break-all font-mono text-lg font-semibold">{saved.sku}</p><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 text-sm">Saved by {saved.actor.name} · <ArtworkTime value={saved.effectiveAt} /></p><p className="mt-3 text-sm">This retained version stays unchanged. The current set is version {data.current.number}.</p><section className={artworkCard + " mt-6"}><h2 className="text-2xl font-semibold">Exact saved components</h2><SetComponentsPreview workspaceId={workspaceId} components={saved.components} /></section><section className={artworkCard + " mt-6"}><h2 className="text-2xl font-semibold">Current eligibility of this version</h2><CheckSetEligibility key={`${setId}:${saved.number}`} workspaceId={workspaceId} setId={setId} version={saved.number} /></section></main>;
}
export default function SetVersionPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading retained set version…</p>}><SetVersion {...props} /></Suspense>; }
