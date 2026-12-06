import { Suspense } from "react";
import Link from "next/link";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { SetComponentsPreview } from "@/components/collections/components-preview";
import { getCollectionService } from "@/lib/collections/runtime";
import { collectionPageData } from "@/lib/collections/pages";
import { getDatabase } from "@/lib/db";
import { getWorkspaceAccess } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Purchased set contents | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; lineId: string }> };
async function Purchase({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, lineId } = await params;
  const data = await collectionPageData(() => getCollectionService().getOrderLine(user, workspaceId, lineId)); const access = await collectionPageData(() => getWorkspaceAccess(getDatabase(), user, workspaceId));
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/collections/sets/${data.setId}`} prefetch={false} className={artworkLink}>Return to current set</Link><h1 className="mt-4 text-3xl font-semibold [overflow-wrap:anywhere]">Purchased contents: {data.snapshot.name}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {access.name}</p><p className="mt-3 break-all font-mono text-lg font-semibold">{data.snapshot.sku} · Purchased version {data.version}</p><p className="mt-3 text-sm">{data.quantity} {data.quantity === 1 ? "set" : "sets"} · {data.market} · Purchased <ArtworkTime value={data.purchaseAt} /></p><p className="mt-3 text-sm text-muted-foreground">These contents were retained on the order line. Later collection edits, set revisions and component retirement do not change this record.</p><section className={artworkCard + " mt-6"}><h2 className="text-2xl font-semibold">Original purchased components</h2><SetComponentsPreview workspaceId={workspaceId} components={data.snapshot.components} /><dl className="mt-5 grid min-w-0 gap-4 text-sm sm:grid-cols-2">{data.snapshot.components.map((component) => <div key={component.variantId}><dt className="break-all font-mono font-semibold">{component.sku}</dt><dd className="mt-1">{component.quantity} per set × {data.quantity} {data.quantity === 1 ? "set" : "sets"} = {component.totalQuantity} total</dd></div>)}</dl></section><Link href={`/workspaces/${workspaceId}/collections/sets/${data.setId}/versions/${data.version}`} prefetch={false} className={artworkLink + " mt-5"}>Open the exact purchased set version</Link></main>;
}
export default function PurchaseSnapshotPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading original purchase contents…</p>}><Purchase {...props} /></Suspense>; }
