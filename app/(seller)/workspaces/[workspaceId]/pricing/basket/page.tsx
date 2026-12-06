import { Suspense } from "react";
import Link from "next/link";
import { PricingBasket } from "@/components/pricing/basket";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getPricingService } from "@/lib/pricing/runtime";
import { collectionPageData } from "@/lib/collections/pages";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Mixed-basket contribution | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Basket({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await collectionPageData(() => getPricingService().basketOptions(user, workspaceId));
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/pricing`} prefetch={false} className={artworkLink}>Back to Pricing and margins</Link><h1 className="mt-4 text-3xl font-semibold">Mixed-basket preview</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Compare quantities using exact saved pricing revisions. Each line keeps its costs, fees and limits; shared order charges are counted once.</p>{data.profiles.length ? <section className={artworkCard + " mt-6"}><PricingBasket key={workspaceId} workspaceId={workspaceId} profiles={data.profiles} /></section> : <p className={artworkCard + " mt-6"}>No saved SKU prices yet. Price a SKU first to include it in a basket.</p>}</main>;
}
export default function PricingBasketPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading basket prices…</p>}><Basket {...props} /></Suspense>; }
