import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getProductService } from "@/lib/products/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Products | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Products({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams;
  if ([query.q, query.sku, query.page].some(Array.isArray)) notFound();
  const { data, workspaces } = await (async () => { try {
    const data = await getProductService().listProducts(user, workspaceId, { q: query.q as string | undefined, sku: query.sku as string | undefined, page: query.page as string | undefined });
    const workspaces = await listAccessibleWorkspaces(getDatabase(), user); return { data, workspaces };
  } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const base = `/workspaces/${workspaceId}/products`;
  const pageHref = (page: number) => `${base}?${new URLSearchParams({ ...(query.sku ? { sku: query.sku as string } : { q: data.query }), page: String(page) })}`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <h1 className="text-3xl font-semibold">Products</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p>
    <p className="mt-3 max-w-prose text-muted-foreground">Keep the exact physical and digital variants you offer, with a stable SKU for each.</p>
    <WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="products" />
    <div className="mb-6 flex flex-wrap gap-5"><Link href={`${base}/new`} prefetch={false} className={artworkLink}>Create product from artwork</Link><Link href={`/workspaces/${workspaceId}/artwork`} prefetch={false} className={artworkLink}>Open Artwork</Link></div>
    <form action={base} className={artworkCard + " mb-6 flex flex-wrap items-end gap-3"} role="search" aria-label="Search products">
      <label className="min-w-0 flex-1 text-sm font-medium">Product name or SKU<input type="search" name="q" defaultValue={data.query} maxLength={200} className="mt-2 min-h-11 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2" /></label>
      <button type="submit" className="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2">Search</button>{data.query && <Link href={base} prefetch={false} className={artworkLink}>Clear search</Link>}
    </form>
    {data.match && <section className={artworkCard + " mb-6 border-primary"} aria-label="Exact SKU match"><h2 className="font-semibold">Exact SKU match</h2><Link prefetch={false} href={`${base}/${data.match.productId}#variant-${data.match.variantId}`} className={artworkLink + " mt-2"}>Open variant {data.match.sku}</Link><p className="mt-2 text-sm">{data.match.status === "archived" ? "Retired · SKU remains reserved" : data.match.status === "active" ? "Active" : "Draft"}</p></section>}
    {data.setMatch && <section className={artworkCard + " mb-6 border-primary"} aria-label="Exact set SKU match"><h2 className="font-semibold">Exact set SKU match</h2><Link prefetch={false} href={`/workspaces/${workspaceId}/collections/sets/${data.setMatch.id}`} className={artworkLink + " mt-2"}>Open set {data.setMatch.sku}: {data.setMatch.name}</Link><p className="mt-2 text-sm">Version {data.setMatch.currentVersion} ? {data.setMatch.status === "archived" ? "Retired" : data.setMatch.status === "active" ? "Active" : "Draft"}</p></section>}
    <h2 className="text-2xl font-semibold">{data.query ? "Search results" : "Your catalogue"}</h2><p className="mt-3 text-sm text-muted-foreground">{data.total} {data.total === 1 ? "product" : "products"}{data.query ? " matching this search" : " in this workspace"}</p>
    {!data.records.length ? <p className={artworkCard + " mt-4"}>{data.setMatch ? "The matching set is shown above. No individually sold products match this search." : data.query ? "No products or SKUs match this search in this workspace. Try another search or clear it." : "No products yet. Open an artwork with a completed master and choose Create product."}</p> : <ul className="mt-5 grid gap-5 sm:grid-cols-2">{data.records.map((product) => <li key={product.id} className={artworkCard + " min-w-0"}><h3 className="text-xl font-semibold [overflow-wrap:anywhere]"><Link prefetch={false} href={`${base}/${product.id}`} className={artworkLink + " text-xl"}>{product.name}</Link></h3><p className="mt-2 text-sm">{product.type === "physical" ? "Physical" : "Digital"} · {product.variantCount} {product.variantCount === 1 ? "variant" : "variants"} · {product.retiredVariantCount} retired</p><p className="mt-3 text-sm [overflow-wrap:anywhere]">Source: {product.sourceArtwork.title}</p><p className="mt-3 text-xs text-muted-foreground">Edited <ArtworkTime value={product.updatedAt} /></p></li>)}</ul>}
    {data.total > data.pageSize && <nav aria-label="Product pages" className="mt-6 flex flex-wrap items-center gap-5">{data.page > 1 && <Link prefetch={false} href={pageHref(data.page - 1)} className={artworkLink}>Previous page</Link>}<p className="text-sm">Page {data.page} of {Math.ceil(data.total / data.pageSize)}</p>{data.page * data.pageSize < data.total && <Link prefetch={false} href={pageHref(data.page + 1)} className={artworkLink}>Next page</Link>}</nav>}
  </main>;
}
export default function ProductsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading products…</p>}><Products {...props} /></Suspense>; }
