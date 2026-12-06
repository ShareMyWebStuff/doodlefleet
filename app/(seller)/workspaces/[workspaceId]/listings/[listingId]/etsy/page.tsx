import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EtsyLinkedListings } from "@/components/etsy-imports/presentation";
import { artworkLink } from "@/components/artwork/presentation";
import { getEtsyImportService } from "@/lib/etsy-imports/runtime";
import { getListingLibraryService } from "@/lib/listings/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Etsy listing and variation mappings | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; listingId: string }> };
async function Mappings({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, listingId } = await params;
  const { data, listing } = await (async () => { try { const data = await getEtsyImportService().listing(user,workspaceId,listingId); const listing = await getListingLibraryService().get(user,workspaceId,listingId); return { data, listing }; } catch(error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><div className="flex flex-wrap gap-5"><Link href={`/workspaces/${workspaceId}/listings/${listingId}`} prefetch={false} className={artworkLink}>Back to the listing editor</Link><Link href={`/workspaces/${workspaceId}/listings`} prefetch={false} className={artworkLink}>Your listings</Link>{data.access.role === "owner" && <Link href={`/workspaces/${workspaceId}/etsy-imports`} prefetch={false} className={artworkLink}>Import from Etsy</Link>}</div>{data.access.role === "owner" && data.links.length > 0 && <Link href={`/workspaces/${workspaceId}/sync-conflicts/${listingId}`} prefetch={false} className={artworkLink + " mt-4 inline-block"}>Sync conflicts for this listing</Link>}<h1 className="mt-4 text-3xl font-semibold">Etsy listing and variation mappings</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-3 text-lg font-semibold [overflow-wrap:anywhere]">Local listing: {listing.listing.title}</p><p className="mt-2 break-all text-xs text-muted-foreground">Local listing ID: {listingId}</p><EtsyLinkedListings data={data} workspaceId={workspaceId} /></main>;
}
export default function EtsyListingMappingsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading saved Etsy identities…</p>}><Mappings {...props} /></Suspense>; }
