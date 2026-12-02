import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { SupplierAccountCard } from "@/components/supplier-connections/presentation";
import { channelLabel, shopCard, shopLink } from "@/components/shops/presentation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getShopSetupService } from "@/lib/workspaces/shop-setup-runtime";
import { getSupplierConnectionService } from "@/lib/supplier-connections/runtime";

export const metadata = { title: "Connections | PeppyPress", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ page?: string | string[] }> };
async function Connections({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams;
  const page = Number(query.page ?? 1); if (Array.isArray(query.page) || !Number.isSafeInteger(page) || page < 1 || page > 1_000_000) notFound();
  const data = await (async () => { try { const options = await getSupplierConnectionService().options(user, workspaceId); const shops = await getShopSetupService().list(user, workspaceId, { page }); const workspaces = await listAccessibleWorkspaces(getDatabase(), user); return { options, shops, workspaces }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const base = `/workspaces/${workspaceId}`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><h1 className="text-3xl font-semibold">Connections</h1><p className="mt-3 font-medium">Active workspace: {data.options.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Connect the supplier account once, then assign it and agree fulfilment ownership separately for each shop.</p><WorkspacePicker workspaces={data.workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="connections" /><SupplierAccountCard account={data.options.account} /><section className="mt-6" aria-labelledby="shop-connections-heading"><h2 id="shop-connections-heading" className="text-2xl font-semibold">Choose the shop to manage</h2><p className="mt-3 text-sm">{data.shops.total} {data.shops.total === 1 ? "shop" : "shops"} · Account checks are shared. Order routing, payment responsibilities and manual fallback belong to the selected shop.</p>{data.shops.records.length ? <ul className="mt-4 grid min-w-0 gap-5 sm:grid-cols-2">{data.shops.records.map((shop) => <li key={shop.id} className={shopCard}><h3 className="text-xl font-semibold [overflow-wrap:anywhere]">{shop.name}</h3><p className="mt-3 text-sm">Channel: {channelLabel(shop.channel)}</p><div className="mt-3 flex flex-col items-start gap-2"><Link href={`${base}/shops/${shop.id}/connections/printshrimp`} prefetch={false} className={shopLink}>PrintShrimp connection and fulfilment</Link><Link href={`${base}/shops/${shop.id}/connections`} prefetch={false} className={shopLink}>Etsy connection</Link><Link href={`${base}/shops/${shop.id}/setup`} prefetch={false} className={shopLink}>Open shop setup</Link></div></li>)}</ul> : <div className={shopCard + " mt-4"}><p>Create a local shop first, then connect and assign the supplier account.</p><Link href={`${base}/shops/setup`} prefetch={false} className={shopLink + " mt-3"}>Set up my shop</Link></div>}</section><nav aria-label="Connection shop pages" className="mt-5 flex flex-wrap gap-5">{page > 1 && <Link href={`${base}/connections?page=${page - 1}`} prefetch={false} className={shopLink}>Previous shops</Link>}{page * data.shops.pageSize < data.shops.total && <Link href={`${base}/connections?page=${page + 1}`} prefetch={false} className={shopLink}>More shops</Link>}</nav></main>;
}
export default function ConnectionsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading connections…</p>}><Connections {...props} /></Suspense>; }
