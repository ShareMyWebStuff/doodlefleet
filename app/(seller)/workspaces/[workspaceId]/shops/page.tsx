import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { channelLabel, connectionLabel, shopCard, shopLink, shopSetupHref, SetupTime } from "@/components/shops/presentation";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getShopSetupService } from "@/lib/workspaces/shop-setup-runtime";

export const metadata = { title: "Shops | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Shops({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const query = await searchParams;
  const page = Number(query.page ?? 1);
  if (Array.isArray(query.page) || !Number.isSafeInteger(page) || page < 1 || page > 1_000_000) notFound();
  const { data, workspaces } = await (async () => {
    try { return { data: await getShopSetupService().list(user, workspaceId, { page }), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; }
    catch (error) { if (error instanceof WorkspaceAccessError && [403, 404].includes(error.status)) notFound(); throw error; }
  })();
  const path = "/workspaces/" + workspaceId + "/shops";
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><p className="text-sm font-medium text-primary">Seller workspace</p><h1 className="mt-2 text-3xl font-semibold">Shops</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 text-muted-foreground">Prepare buyer-facing settings, record channel changes and review each shop on desktop and mobile.</p>
    <WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="shops" />
    <div className="flex flex-wrap items-center justify-between gap-4"><p className="font-medium">{data.total} {data.total === 1 ? "shop" : "shops"}</p><Link href={path + "/setup"} prefetch={false} className={shopLink}>Set up my shop</Link></div>
    {data.records.length ? <ul className="mt-5 grid gap-5 sm:grid-cols-2">{data.records.map((shop) => <li key={shop.id} className={shopCard}><h2 className="text-xl font-semibold [overflow-wrap:anywhere]"><Link href={shopSetupHref(workspaceId, shop.id)} prefetch={false} className={shopLink}>{shop.name}</Link></h2><p className="mt-3 font-medium">Channel: {channelLabel(shop.channel)}</p><p className="mt-2 text-sm">Connection: {connectionLabel(shop.connection.status)}</p><p className="mt-2 text-sm text-muted-foreground">{shop.revision === 0 ? "Local setup not started." : "Local setup saved."}</p><p className="mt-2 text-xs text-muted-foreground">Updated <SetupTime value={shop.updatedAt} /></p><Link href={shopSetupHref(workspaceId, shop.id)} prefetch={false} className={shopLink + " mt-3"}>Open shop setup</Link></li>)}</ul> : <section className={shopCard + " mt-5"}><h2 className="text-xl font-semibold">Start your first shop</h2><p className="mt-3 text-muted-foreground">Save a local shop name, then prepare the sections, branding and information buyers should see.</p><Link href={path + "/setup"} prefetch={false} className={shopLink}>Set up my shop</Link></section>}
    <nav aria-label="Shop list pages" className="mt-5 flex flex-wrap gap-5">{data.page > 1 && <Link href={path + "?page=" + (data.page - 1)} prefetch={false} className={shopLink}>Previous shops</Link>}{data.page * data.pageSize < data.total && <Link href={path + "?page=" + (data.page + 1)} prefetch={false} className={shopLink}>More shops</Link>}</nav>
  </main>;
}
export default function ShopsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading shops…</p>}><Shops {...props} /></Suspense>; }
