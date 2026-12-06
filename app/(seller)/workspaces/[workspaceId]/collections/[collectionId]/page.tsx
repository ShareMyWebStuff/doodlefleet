import { Suspense } from "react";
import Link from "next/link";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { CollectionMembershipForm } from "@/components/collections/membership-form";
import { getCollectionService } from "@/lib/collections/runtime";
import { collectionPageData } from "@/lib/collections/pages";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Collection products | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; collectionId: string }> };
async function Collection({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, collectionId } = await params;
  const { data, options } = await collectionPageData(async () => { const service = getCollectionService(); const data = await service.getCollection(user, workspaceId, collectionId); const options = await service.options(user, workspaceId, { collectionId }); return { data, options }; });
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/collections`} prefetch={false} className={artworkLink}>Back to Collections and sets</Link><h1 className="mt-4 text-3xl font-semibold [overflow-wrap:anywhere]">{data.collection.name}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">These products remain individually sellable. Removing a product here leaves every saved set and historical purchase intact.</p><Link href={`/workspaces/${workspaceId}/collections/sets/new?collectionId=${collectionId}`} prefetch={false} className={artworkLink + " mt-4"}>Create a set from these products</Link><section className={artworkCard + " mt-6"}><h2 className="text-2xl font-semibold">Collection membership</h2><CollectionMembershipForm key={`${collectionId}:${data.collection.revision}`} workspaceId={workspaceId} products={options.products} collection={{ id: collectionId, name: data.collection.name, revision: data.collection.revision, productIds: data.products.map((product) => product.id) }} /></section><section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Open an individual product</h2>{!data.products.length ? <p className="mt-3 text-sm">This collection is empty.</p> : <ul className="mt-3 divide-y">{data.products.map((product) => <li key={product.id} className="py-3"><Link href={`/workspaces/${workspaceId}/products/${product.id}`} prefetch={false} className={artworkLink}>{product.name}</Link></li>)}</ul>}</section></main>;
}
export default function CollectionPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading collection…</p>}><Collection {...props} /></Suspense>; }
