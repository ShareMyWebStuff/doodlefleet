import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FetchEtsyImportForm } from "@/components/etsy-imports/forms";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getEtsyImportService } from "@/lib/etsy-imports/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Import from Etsy | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Imports({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await (async () => { try { return await getEtsyImportService().options(user,workspaceId); } catch(error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/listings`} prefetch={false} className={artworkLink}>Back to Your listings</Link><h1 className="mt-4 text-3xl font-semibold">Import from Etsy</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Fetch a connected shop, inspect its identities and exact SKUs, then confirm each Create, Match or Skip decision. Similar titles do not establish a match.</p><section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">Choose the source shop</h2><FetchEtsyImportForm key={workspaceId} workspaceId={workspaceId} data={data} /></section><section className="mt-8" aria-labelledby="etsy-import-history"><h2 id="etsy-import-history" className="text-2xl font-semibold">Saved import previews</h2>{!data.batches.length ? <p className={artworkCard + " mt-4"}>No Etsy previews yet. Fetching stores a review snapshot and leaves local drafts and catalogue records untouched.</p> : <ul className="mt-4 space-y-4">{data.batches.map((batch) => <li key={batch.id} className={artworkCard}><Link href={`/workspaces/${workspaceId}/etsy-imports/${batch.id}`} prefetch={false} className={artworkLink}>{batch.shopName} · Etsy {batch.externalShopName}</Link><p className="mt-2 text-sm">Shop ID {batch.externalShopId} · {batch.source === "local_review" ? "Review of retained data" : "Read-only Etsy fetch"}</p><p className="mt-2 text-sm">{batch.applied} applied · {batch.skipped} skipped · {batch.pending} pending / {batch.total} listings</p><p className="mt-2 text-xs text-muted-foreground">{batch.actorName} · <ArtworkTime value={batch.createdAt} /></p></li>)}</ul>}</section></main>;
}
export default function EtsyImportsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading Etsy import options…</p>}><Imports {...props} /></Suspense>; }
