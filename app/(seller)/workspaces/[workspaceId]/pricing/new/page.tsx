import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { normalizeMarket } from "@/lib/suppliers/policy";
import { PricingEditor } from "@/components/pricing/editor";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getPricingService } from "@/lib/pricing/runtime";
import { PRICING_CURRENCIES, type PricingCurrency } from "@/lib/pricing/calculations";
import { collectionPageData } from "@/lib/collections/pages";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

const supplierField = "mt-2 min-h-11 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2";
const supplierButton = "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2";
export const metadata = { title: "Price a SKU | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ variantId?: string | string[]; market?: string | string[]; currency?: string | string[] }> };
async function NewPricing({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams;
  const data = await collectionPageData(async () => {
    if (Object.values(query).some(Array.isArray)) throw new WorkspaceAccessError(400, "Provide each pricing selector only once.");
    const variantId = query.variantId as string | undefined, market = normalizeMarket(query.market ?? "GB"), rawCurrency = query.currency ?? "GBP";
    if (typeof rawCurrency !== "string" || !(PRICING_CURRENCIES as readonly string[]).includes(rawCurrency)) throw new WorkspaceAccessError(400, "Choose a supported pricing currency.");
    const currency = rawCurrency as PricingCurrency;
    const service = getPricingService(), options = await service.options(user, workspaceId, { variantId }); const variant = options.variants.find((item) => item.id === variantId);
    if (variant) { const existing = await service.findForVariantMarket(user, workspaceId, { variantId: variant.id, market }); if (existing.profile) redirect(`/workspaces/${workspaceId}/pricing/${existing.profile.id}`); }
    const source = variant ? await service.costSource(user, workspaceId, { variantId: variant.id, market, currency }) : null;
    return { options, variant, source, market, currency };
  });
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/pricing`} prefetch={false} className={artworkLink}>Back to Pricing and margins</Link><h1 className="mt-4 text-3xl font-semibold">Price a SKU</h1><p className="mt-3 font-medium">Active workspace: {data.options.access.name}</p><form method="get" className={artworkCard + " mt-6 grid min-w-0 gap-4 sm:grid-cols-2"}><label className="min-w-0 text-sm font-medium">Catalogue SKU<select name="variantId" defaultValue={data.variant?.id ?? ""} required className={supplierField}><option value="">Choose a SKU</option>{data.options.variants.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.productName} · {item.size ?? "Digital"} {item.frame ?? ""}</option>)}</select></label><label className="text-sm font-medium">Market (two-letter country code)<input name="market" defaultValue={data.market} pattern="[A-Za-z]{2}" minLength={2} maxLength={2} required className={supplierField} /></label><label className="text-sm font-medium">Currency<select name="currency" defaultValue={data.currency} className={supplierField}>{PRICING_CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select></label><button className={supplierButton + " self-end"} type="submit">Open pricing form</button></form>{!data.options.variants.length && <p className="mt-4">Create a product and variant first from Products.</p>}{data.variant && data.source && <section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">{data.variant.productName} · {data.market}</h2><p className="mt-2 text-sm">Save a proposal for this exact SKU and market. Future visits open its saved pricing profile.</p><PricingEditor key={`${data.variant.id}:${data.market}:${data.currency}`} workspaceId={workspaceId} variant={data.variant} market={data.market} source={data.source} currency={data.currency} /></section>}</main>;
}
export default function NewPricingPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading SKU pricing…</p>}><NewPricing {...props} /></Suspense>; }
