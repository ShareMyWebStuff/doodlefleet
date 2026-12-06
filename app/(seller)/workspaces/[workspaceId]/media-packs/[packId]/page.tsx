import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkLink } from "@/components/artwork/presentation";
import { MediaPackEditor } from "@/components/media-packs/editor";
import { getMediaAssetService, getMediaPackService } from "@/lib/media-packs/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Prepare listing media pack | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; packId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Pack({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, packId } = await params; const query = await searchParams; if (Array.isArray(query.sceneRevisionId)) notFound(); const sceneRevisionId = query.sceneRevisionId;
  const { data, options, assets } = await (async () => { try {
    const service = getMediaPackService(); const data = await service.get(user, workspaceId, packId); const options = await service.options(user, workspaceId, { listingId: data.pack.listing.id, sceneRevisionId }); const assets = await getMediaAssetService().list(user, workspaceId, packId); return { data, options, assets };
  } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const key = `${packId}:${data.current.number}:${data.current.heroReview?.id ?? ""}:${data.versions.length}`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/media-packs`} prefetch={false} className={artworkLink}>Back to listing media packs</Link><p className="mt-4 text-sm font-medium text-primary">Studio · Listing media pack</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{data.pack.listing.title}</h1><p className="mt-3 text-lg font-semibold [overflow-wrap:anywhere]">{data.pack.destination.shopName} · Etsy</p><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><MediaPackEditor key={key} workspaceId={workspaceId} initial={data} initialOptions={options} initialAssets={assets.assets} initialSceneRevisionId={sceneRevisionId} /></main>;
}
export default function PackPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading private listing gallery…</p>}><Pack {...props} /></Suspense>; }
