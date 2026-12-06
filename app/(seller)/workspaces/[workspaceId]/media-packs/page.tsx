import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { OpenMediaPack } from "@/components/media-packs/create";
import { getMediaPackService } from "@/lib/media-packs/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Listing media packs | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Packs({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams;
  if (Array.isArray(query.page) || Array.isArray(query.listingId) || Array.isArray(query.sceneRevisionId)) notFound();
  const page = query.page ?? "1"; const listingId = query.listingId; const sceneRevisionId = query.sceneRevisionId;
  const { data, options, workspaces } = await (async () => { try {
    const service = getMediaPackService(); const data = await service.list(user, workspaceId, { page }); const options = await service.options(user, workspaceId, { listingId, sceneRevisionId }); const workspaces = await listAccessibleWorkspaces(getDatabase(), user); return { data, options, workspaces };
  } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const path = `/workspaces/${workspaceId}/media-packs`; const pageHref = (value: number) => { const next = new URLSearchParams({ page: String(value) }); if (listingId) next.set("listingId", listingId); if (sceneRevisionId) next.set("sceneRevisionId", sceneRevisionId); return path + "?" + next; };
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><p className="text-sm font-medium text-primary">Studio</p><h1 className="mt-2 text-3xl font-semibold">Listing media packs</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Prepare a gallery for one listing and one shop. Keep its hero, image order, alt text and approved versions together.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="media-packs" />
    <section aria-labelledby="saved-media-heading"><h2 id="saved-media-heading" className="text-2xl font-semibold">Saved media packs</h2><p className="mt-3 text-sm">{data.total} {data.total === 1 ? "pack" : "packs"} · most recently edited first</p><ul className="mt-4 grid gap-5 sm:grid-cols-2">{data.records.map((pack) => <li key={pack.id} className={artworkCard + " min-w-0"}><h3 className="text-xl font-semibold [overflow-wrap:anywhere]"><Link href={`${path}/${pack.id}`} prefetch={false} className={artworkLink}>{pack.listing.title}</Link></h3><p className="mt-3 font-medium [overflow-wrap:anywhere]">{pack.destination.shopName} · Etsy</p><p className="mt-2 text-sm">Draft revision {pack.currentRevision} · {pack.latestApprovedVersion ? `Latest approved version ${pack.latestApprovedVersion}` : "Awaiting first approval"}</p><p className="mt-3 text-xs text-muted-foreground">Edited <ArtworkTime value={pack.updatedAt} /></p></li>)}</ul>{!data.records.length && <p className={artworkCard + " mt-4"}>No media packs yet. Choose a listing and destination shop below.</p>}<nav aria-label="Media pack pages" className="mt-5 flex gap-5">{data.page > 1 && <Link href={pageHref(data.page - 1)} prefetch={false} className={artworkLink}>Previous page</Link>}{data.page * data.pageSize < data.total && <Link href={pageHref(data.page + 1)} prefetch={false} className={artworkLink}>Next page</Link>}</nav></section>
    <OpenMediaPack key={`${workspaceId}:${listingId ?? ""}:${sceneRevisionId ?? ""}`} workspaceId={workspaceId} options={options} initialListingId={listingId} initialSceneRevisionId={sceneRevisionId} />
  </main>;
}
export default function PacksPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading listing media packs…</p>}><Packs {...props} /></Suspense>; }
