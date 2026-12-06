import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getProductService } from "@/lib/products/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Linked listing | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; productId: string; linkId: string }> };
async function LinkedListing({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, productId, linkId } = await params;
  const data = await (async () => { try { return await getProductService().getProduct(user, workspaceId, productId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const link = data.links.find((entry) => entry.id === linkId); if (!link) notFound();
  const variant = data.variants.find((entry) => entry.id === link.variantId)!;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/products/${productId}#variant-${variant.id}`} prefetch={false} className={artworkLink}>Back to product variant {variant.sku}</Link><h1 className="mt-4 text-3xl font-semibold [overflow-wrap:anywhere]">{link.listing.title}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Linked listing destination</h2><dl className="mt-4 grid gap-5 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">Shop and channel</dt><dd className="mt-1 [overflow-wrap:anywhere]">{link.shop.name} · Etsy</dd></div><div><dt className="text-muted-foreground">Listing state</dt><dd className="mt-1">{link.listing.status}</dd></div><div><dt className="text-muted-foreground">Product</dt><dd className="mt-1 [overflow-wrap:anywhere]">{data.product.name}</dd></div><div><dt className="text-muted-foreground">SKU and variant state</dt><dd className="mt-1 [overflow-wrap:anywhere]">{variant.sku} · {variant.status === "archived" ? "Retired" : variant.status === "active" ? "Active" : "Draft"}</dd></div><div><dt className="text-muted-foreground">Linked</dt><dd className="mt-1"><ArtworkTime value={link.createdAt} /></dd></div></dl><p className="mt-4 text-sm text-muted-foreground">This local association records the intended destination. It does not confirm marketplace publication or authorisation.</p>{link.listing.status === "draft" && <Link href={`/workspaces/${workspaceId}/listings/${link.listing.id}`} prefetch={false} className={artworkLink + " mt-3"}>Open draft listing</Link>}</section></main>;
}
export default function LinkedListingPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading linked listing…</p>}><LinkedListing {...props} /></Suspense>; }
