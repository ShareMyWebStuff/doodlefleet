import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { SetEditor } from "@/components/collections/set-editor";
import { getCollectionService } from "@/lib/collections/runtime";
import { collectionPageData } from "@/lib/collections/pages";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Create sellable set | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ collectionId?: string | string[] }> };
async function NewSet({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const { collectionId } = await searchParams; if (Array.isArray(collectionId)) notFound();
  const { options, source } = await collectionPageData(async () => { const service = getCollectionService(); const options = await service.options(user, workspaceId, { collectionId }); const source = collectionId ? await service.getCollection(user, workspaceId, collectionId) : null; return { options, source }; });
  const productIds = source ? new Set(source.products.map((product) => product.id)) : null; const variants = productIds ? options.variants.filter((variant) => productIds.has(variant.productId)) : options.variants;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={source ? `/workspaces/${workspaceId}/collections/${source.collection.id}` : `/workspaces/${workspaceId}/collections`} prefetch={false} className={artworkLink}>Back to Collections and sets</Link><h1 className="mt-4 text-3xl font-semibold">Create sellable set</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {options.access.name}</p><section className={artworkCard + " mt-6"}><h2 className="text-2xl font-semibold">Choose exact component SKUs</h2>{variants.length ? <SetEditor key={`${workspaceId}:${collectionId ?? "all"}`} workspaceId={workspaceId} variants={variants} sourceName={source?.collection.name} /> : <p className="mt-4">There are no component variants available here. Add a variant to an individual product first.</p>}</section></main>;
}
export default function NewSetPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening set editor…</p>}><NewSet {...props} /></Suspense>; }
