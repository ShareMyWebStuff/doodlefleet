import { Suspense } from "react";
import Link from "next/link";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { SupplierOptionDocument } from "@/components/suppliers/documents";
import { WithdrawSupplierOption } from "@/components/suppliers/option-form";
import { CreateSupplierSample } from "@/components/suppliers/sample-forms";
import { getSupplierService } from "@/lib/suppliers/runtime";
import { supplierPageData } from "@/lib/suppliers/pages";
import { supplierMarket } from "@/lib/suppliers/display";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Supplier option and samples | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; optionId: string }> };
async function Option({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, optionId } = await params;
  const { data, options } = await supplierPageData(async () => { const service = getSupplierService(); const data = await service.getOption(user, workspaceId, optionId); const options = await service.options(user, workspaceId); return { data, options }; });
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/suppliers`} prefetch={false} className={artworkLink}>Back to Suppliers and samples</Link><h1 className="mt-4 text-3xl font-semibold [overflow-wrap:anywhere]">{data.option.name}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><section className={artworkCard + " mt-6"}><h2 className="text-2xl font-semibold">Recorded supplier capability</h2><SupplierOptionDocument option={data.option} /></section>
    <section className="mt-8" aria-labelledby="samples-heading"><h2 id="samples-heading" className="text-2xl font-semibold">Samples and decisions</h2>{!data.samples.length ? <p className={artworkCard + " mt-4"}>No samples recorded for this exact option. Spend approval and quality sign-off will be recorded separately.</p> : <ul className="mt-4 grid min-w-0 gap-5 sm:grid-cols-2">{data.samples.map((sample) => { const inspection = sample.inspections[0]; return <li key={sample.id} className={artworkCard + " min-w-0"}><Link href={`/workspaces/${workspaceId}/suppliers/options/${optionId}/samples/${sample.id}`} prefetch={false} className={artworkLink}>{sample.variant.sku} · {supplierMarket(sample.market)}</Link><p className="mt-3 text-sm">Spend: {sample.spendRequest?.status === "approved" ? "Approved" : sample.spendRequest?.status?.replaceAll("_", " ") ?? "Not requested"}</p><p className="mt-2 text-sm">Quality: {inspection?.request?.status === "approved" ? "Signed off" : inspection?.request?.status?.replaceAll("_", " ") ?? "Not signed off"}</p><p className="mt-3 text-xs text-muted-foreground">Recorded <ArtworkTime value={sample.createdAt} /></p></li>; })}</ul>}</section>
    {!data.option.withdrawnAt && <section className={artworkCard + " mt-6"}><h2 className="text-2xl font-semibold">Record a sample for this option</h2><CreateSupplierSample key={optionId} workspaceId={workspaceId} optionId={optionId} options={options} currency={data.option.costs.currency} defaultCost={data.option.costs.sampleCostMinor} /></section>}
    <section className={artworkCard + " mt-6"}><h2 className="text-2xl font-semibold">Mapped variants and markets</h2>{!data.mappings.length ? <p className="mt-4 text-sm">No variants are mapped to this option.</p> : <ul className="mt-4 divide-y">{data.mappings.map((mapping) => <li key={mapping.id} className="py-3"><Link href={`/workspaces/${workspaceId}/products/${mapping.productId}/variants/${mapping.variantId}?market=${encodeURIComponent(mapping.market)}`} prefetch={false} className={artworkLink}>{mapping.sku} · {supplierMarket(mapping.market)}</Link><p className="mt-2 text-sm">Mapping revision {mapping.number}. Open the variant to check current production readiness.</p></li>)}</ul>}</section>
    {!data.option.withdrawnAt && <details className={artworkCard + " mt-6"}><summary className="min-h-8 cursor-pointer font-semibold">Withdraw this supplier option</summary><p className="mt-3 text-sm">Withdrawal immediately blocks its production mappings. Sample evidence and earlier decisions remain available.</p><WithdrawSupplierOption workspaceId={workspaceId} optionId={optionId} /></details>}
  </main>;
}
export default function SupplierOptionPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading supplier option…</p>}><Option {...props} /></Suspense>; }
