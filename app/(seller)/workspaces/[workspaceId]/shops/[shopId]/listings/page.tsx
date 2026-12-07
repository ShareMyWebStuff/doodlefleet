import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EtsyActionForm } from "@/components/etsy/action-form";
import { EtsyCatalogueControls } from "@/components/etsy-imports/catalogue-controls";
import { EtsyListingLifecycleControls } from "@/components/etsy-lifecycle/controls";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getEtsyCatalogueService } from "@/lib/etsy-imports/catalogue-runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import type { EtsyCatalogueFilters } from "@/lib/etsy-imports/catalogue";

export const metadata = { title: "Shop listings | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; shopId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const field = "mt-2 min-h-11 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2";
const stateLabels: Record<string, string> = { active: "Active on Etsy", inactive: "Inactive on Etsy", sold_out: "Sold out on Etsy", draft: "Draft on Etsy", expired: "Expired on Etsy", deleted: "Deleted from Etsy" };
const localLabels: Record<string, string> = { draft: "Draft in DoodleFleet", active: "Active in DoodleFleet", archived: "Archived in DoodleFleet" };
function href(base: string, filters: EtsyCatalogueFilters, page: number) { const query = new URLSearchParams(); if (filters.q) query.set("q", filters.q); if (filters.state) query.set("state", filters.state); if (page > 1) query.set("page", String(page)); return base + (query.size ? "?" + query : ""); }

async function Listings({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, shopId } = await params, query = await searchParams;
  const data = await (async () => {
    try { return await getEtsyCatalogueService().get(user, workspaceId, shopId, query); }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
  })();
  const base = `/workspaces/${workspaceId}/shops/${shopId}/listings`, workspace = `/workspaces/${workspaceId}`, connections = `/workspaces/${workspaceId}/shops/${shopId}/connections`;
  const filtered = Boolean(data.filters.q || data.filters.state);
  return <main id="main-content" tabIndex={-1} className="w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <p className="text-sm font-medium text-primary">Shop listings</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{data.shop.externalShopName ?? data.shop.name}</h1>
    <p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p>
    <p className="mt-3 max-w-prose text-muted-foreground">Browse your existing Etsy listings before creating local drafts or resolving product and SKU matches. Etsy status and DoodleFleet editing status are shown separately.</p>
    <nav aria-label="Shop listing tools" className="mt-5 flex flex-wrap gap-x-5 gap-y-2"><Link href={`${workspace}/listings/new`} prefetch={false} className={artworkLink}>Create a listing</Link><Link href={`${workspace}/listings`} prefetch={false} className={artworkLink}>Local drafts and publishing</Link><Link href={connections} prefetch={false} className={artworkLink}>Shop connection</Link><Link href={`${workspace}/shops/${shopId}/setup`} prefetch={false} className={artworkLink}>Shop setup</Link></nav>
    <section aria-labelledby="etsy-catalogue-refresh" className={artworkCard + " mt-6"}>
      <h2 id="etsy-catalogue-refresh" className="text-xl font-semibold">Etsy catalogue</h2>
      <p className="mt-3 text-sm">Last successful refresh: {data.sync.lastSuccessfulRefresh ? <time dateTime={data.sync.lastSuccessfulRefresh}>{new Date(data.sync.lastSuccessfulRefresh).toISOString().replace("T", " ").slice(0, 16)} UTC</time> : "Not yet refreshed"}</p>
      <div className="mt-4"><EtsyCatalogueControls key={`${workspaceId}:${shopId}`} workspaceId={workspaceId} shopId={shopId} initial={data} /></div>
      {data.readIssue && <div className="mt-4 space-y-3 rounded-lg border p-4"><p className="text-sm [overflow-wrap:anywhere]">{data.readIssue}</p>{data.shop.connected && data.permissions.readApproved ? <EtsyActionForm workspaceId={workspaceId} shopId={shopId} action="start_listing_reads" label="Authorise Etsy listing reads" /> : <Link href={connections} prefetch={false} className={artworkLink}>{data.shop.connected ? "Review Etsy app access" : "Connect my Etsy shop"}</Link>}</div>}
    </section>
    <form key={`${shopId}:${data.filters.q}:${data.filters.state}`} method="get" className={artworkCard + " mt-5 grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,20rem)]"}>
      <label className="min-w-0 text-sm font-medium">Search titles, SKUs or Etsy IDs<input name="q" maxLength={200} defaultValue={data.filters.q} className={field} /></label>
      <label className="min-w-0 text-sm font-medium">Etsy marketplace status<select name="state" defaultValue={data.filters.state ?? ""} className={field}><option value="">All Etsy statuses</option>{Object.entries(stateLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}</select></label>
      <div className="flex flex-wrap gap-4 sm:col-span-2"><button type="submit" className="min-h-11 rounded-lg border px-4 py-2 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">Apply listing filters</button>{filtered && <Link href={base} prefetch={false} className={artworkLink}>Clear filters</Link>}</div>
    </form>
    <p role="status" className="mt-5 text-sm">{data.total} {data.total === 1 ? "listing" : "listings"}{filtered ? " match these filters" : " in this Etsy catalogue"} · Page {data.filters.page} of {data.pageCount}</p>
    {!data.records.length ? <section className={artworkCard + " mt-4"}><h2 className="text-xl font-semibold">{filtered ? "No matching Etsy listings" : data.sync.batchId ? "Your Etsy shop has no listings yet" : "Your Etsy catalogue is loading"}</h2><p className="mt-3 text-sm">{filtered ? "Clear or adjust the filters to see the other saved listings." : data.sync.batchId ? "Start a listing in DoodleFleet, then use the existing review and publishing flow when it is ready." : data.permissions.canRead ? "Existing Etsy listings will appear after the read-only import completes." : "Connect the intended shop and authorise listing reads to see its catalogue here."}</p>{data.sync.batchId && !filtered && <Link href={`${workspace}/listings/new`} prefetch={false} className={artworkLink + " mt-4"}>Create a listing</Link>}</section>
      : <ul className="mt-4 grid min-w-0 gap-5 xl:grid-cols-2">{data.records.map((listing) => <li key={listing.externalListingId} data-etsy-listing-id={listing.externalListingId} className={artworkCard}>
        <div className="flex min-w-0 items-start gap-4">{listing.thumbnailUrl && <Image src={listing.thumbnailUrl} alt="" unoptimized width={100} height={80} referrerPolicy="no-referrer" className="h-20 w-24 shrink-0 rounded-lg object-cover" />}<div className="min-w-0"><h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{listing.title}</h2><p className="mt-2 text-sm font-semibold">{stateLabels[listing.state] ?? `Last known Etsy status: ${listing.state}`}</p><p className="mt-2 text-sm">{listing.localListing ? localLabels[listing.localListing.status] ?? `${listing.localListing.status} in DoodleFleet` : "No local draft yet"}</p></div></div>
        <p className="mt-4 text-sm">Etsy listing ID: {listing.externalListingId}</p><p className="mt-2 text-sm [overflow-wrap:anywhere]">SKU: {listing.skus.join(", ") || "No SKU supplied"}</p>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">{listing.etsyUrl && listing.state !== "deleted" && <a href={listing.etsyUrl} target="_blank" rel="noopener noreferrer" className={artworkLink}>Open on Etsy</a>}{listing.localListing && <><Link href={listing.localListing.href} prefetch={false} className={artworkLink}>Open local draft</Link><Link href={listing.localListing.href + "/publication"} prefetch={false} className={artworkLink}>Review and publish</Link></>}<Link href={listing.reviewHref} prefetch={false} className={artworkLink}>{listing.mappingRequired ? "Review catalogue matches" : "Review saved matches"}</Link></div>
        <div className="mt-5 border-t pt-4"><EtsyListingLifecycleControls workspaceId={workspaceId} shopId={shopId} externalListingId={listing.externalListingId} title={listing.title} shopName={data.shop.externalShopName ?? data.shop.name} state={listing.state} canState={data.permissions.canState && listing.state !== "deleted"} canDelete={data.permissions.canDelete && listing.state !== "deleted"} /></div>
      </li>)}</ul>}
    {data.pageCount > 1 && <nav aria-label="Etsy catalogue pages" className="mt-6 flex flex-wrap gap-5">{data.filters.page > 1 && <Link href={href(base, data.filters, data.filters.page - 1)} prefetch={false} className={artworkLink}>Previous page</Link>}{data.filters.page < data.pageCount && <Link href={href(base, data.filters, data.filters.page + 1)} prefetch={false} className={artworkLink}>Next page</Link>}</nav>}
  </main>;
}

export default function ShopListingsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading shop listings…</p>}><Listings {...props} /></Suspense>; }
