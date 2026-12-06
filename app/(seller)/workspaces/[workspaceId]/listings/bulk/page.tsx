import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { BulkPreviewForm } from "@/components/bulk-listings/forms";
import { getBulkListingService } from "@/lib/bulk-listings/runtime";
import { BulkListingError } from "@/lib/bulk-listings/policy";
import { getListingLibraryService } from "@/lib/listings/runtime";
import { listingLibraryHref } from "@/lib/listings/links";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Bulk edit listings | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Bulk({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params, query = await searchParams;
  const data = await (async () => { try {
    if (Object.values(query).some(Array.isArray)) throw new WorkspaceAccessError(400, "Provide each listing filter once.");
    const result = await getListingLibraryService().list(user, workspaceId, { q: query.q, shopId: query.shopId, channel: query.channel, completeness: query.completeness, page: query.page });
    const service = getBulkListingService(), page = await service.selection(user, workspaceId, { scope: "page", filters: result.filters }), filtered = await service.selection(user, workspaceId, { scope: "filtered", filters: result.filters }), history = await service.list(user, workspaceId);
    return { result, page, filtered, history };
  } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof BulkListingError) && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const { result, page, filtered, history } = data;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={listingLibraryHref(workspaceId, result.filters)} prefetch={false} className={artworkLink}>Back to the filtered listing library</Link><h1 className="mt-4 text-3xl font-semibold">Bulk edit listings</h1><p className="mt-3 font-semibold">Active workspace: {result.access.name}</p><p className="mt-3 max-w-prose">Choose a fixed selection, inspect each proposed change and exclusion, then ask the workspace owner to approve the exact preview. Opening this form changes no listing.</p><section className={artworkCard + " mt-6"}><h2 className="text-2xl font-semibold">Prepare a new preview</h2><BulkPreviewForm workspaceId={workspaceId} workspaceName={result.access.name} filters={result.filters} records={result.records.map(({ listing, editor, assessment }) => ({ id: listing.id, title: listing.title, shopId: editor.shopId, shopName: assessment.shop?.name ?? "No shop selected" }))} pageSelection={page} filteredSelection={filtered} canEtsy={result.access.role === "owner"} /></section><section className="mt-7" aria-labelledby="saved-batches"><h2 id="saved-batches" className="text-2xl font-semibold">Saved previews and results</h2>{!history.batches.length ? <p className={artworkCard + " mt-4"}>No bulk previews have been prepared in this workspace.</p> : <ul className="mt-4 space-y-4">{history.batches.map((batch) => <li key={batch.id} className={artworkCard}><Link href={`/workspaces/${workspaceId}/listings/bulk/${batch.id}`} prefetch={false} className={artworkLink}>Open {batch.mode === "local" ? "local" : "Etsy"} batch - {batch.count} listings</Link><p className="mt-3 text-sm">{batch.shops.map((shop) => `${shop.name}: ${shop.count}`).join("; ")}</p><p className="mt-2 text-sm">{batch.approved ? "Preview approved" : "Awaiting exact preview approval"} - {batch.actorName} - <ArtworkTime value={batch.createdAt} /></p></li>)}</ul>}</section></main>;
}
export default function BulkListingsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading listing scopes and saved batches...</p>}><Bulk {...props} /></Suspense>; }
