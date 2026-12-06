import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { getEtsySyncService } from "@/lib/etsy-sync/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Sync conflicts | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Conflicts({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const { data, workspaces } = await (async () => { try { return { data: await getEtsySyncService().list(user, workspaceId), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/publishing`} prefetch={false} className={artworkLink}>Back to the publishing queue</Link><h1 className="mt-4 text-3xl font-semibold">Sync conflicts</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-sm">Compare linked listings before choosing which fields to change. Opening the saved queue does not overwrite Etsy or DoodleFleet.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="sync-conflicts" /><section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">Linked Etsy listings</h2>{!data.listings.length ? <p className="mt-4">No verified Etsy listing links are available. <Link href={`/workspaces/${workspaceId}/etsy-imports`} prefetch={false} className={artworkLink}>Import and match an existing listing</Link> or publish an approved draft first.</p> : <ul className="mt-4 divide-y">{data.listings.map((listing) => <li key={listing.listingId} className="grid min-w-0 gap-4 py-4 sm:grid-cols-3"><div className="min-w-0"><Link href={`/workspaces/${workspaceId}/sync-conflicts/${listing.listingId}`} prefetch={false} className={artworkLink + " [overflow-wrap:anywhere]"}>{listing.title}</Link><p className="mt-2 text-sm [overflow-wrap:anywhere]">{listing.shopName} · Etsy {listing.externalShopName}</p><p className="mt-1 text-xs">Etsy listing {listing.externalListingId}</p></div><div className="text-sm"><p className="font-semibold">{listing.conflicts} conflicting fields</p><p className="mt-2">{listing.changes} changed fields · {listing.unavailable} unavailable</p></div><div className="text-sm"><p>Last checked: {listing.lastCheckedAt ? <ArtworkTime value={listing.lastCheckedAt} /> : "Not checked — review required"}</p></div></li>)}</ul>}</section></main>;
}
export default function SyncConflictsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading linked listing comparisons…</p>}><Conflicts {...props} /></Suspense>; }
