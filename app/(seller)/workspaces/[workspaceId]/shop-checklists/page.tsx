import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { checklistLink, checklistPath } from "@/components/shop-checklists/document";
import { CHECK_STATUS } from "@/components/shop-checklists/labels";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getShopChecklistService } from "@/lib/workspaces/shop-checklist-runtime";

export const metadata = { title: "Shop checks | DoodleFleet", robots: { index: false, follow: false } };
async function ShopChecks({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const { data, workspaces } = await (async () => {
    try { return { data: await getShopChecklistService().list(user, workspaceId), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; }
    catch (error) { if (error instanceof WorkspaceAccessError && [403, 404].includes(error.status)) notFound(); throw error; }
  })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><p className="text-sm font-medium text-primary">Work</p><h1 className="mt-2 text-3xl font-semibold">Shop checks</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Merchant ownership, external checks and policy reviews for each shop and sales market.</p>
    <WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="shop-checklists" />
    {data.access.role === "owner" && <section className="rounded-xl border bg-card p-5 sm:p-6"><h2 className="text-xl font-semibold">Your saved shops</h2>{data.shops.length ? <ul className="mt-3 divide-y">{data.shops.map((shop) => <li key={shop.id} className="py-3"><Link href={checklistPath(workspaceId, shop.id)} prefetch={false} className={checklistLink}>{shop.name} — open checklist</Link></li>)}</ul> : <p className="mt-3 text-muted-foreground">Save a local shop name to start its checklist.</p>}<Link href={`/workspaces/${workspaceId}/shops/setup`} prefetch={false} className={checklistLink + " mt-3"}>Set up a local shop</Link></section>}
    {data.access.role === "reviewer" && <section className="mt-5 rounded-xl border bg-card p-5 sm:p-6"><h2 className="text-xl font-semibold">Assigned checks</h2>{data.assignments.length ? <ul className="mt-3 divide-y">{data.assignments.map((item) => <li key={item.id} className="py-4"><Link href={checklistPath(workspaceId, item.shopId) + "/" + item.id} prefetch={false} className={checklistLink}>{item.sourceId} · {item.title}</Link><p className="mt-2 text-sm [overflow-wrap:anywhere]">{item.shopName} · {item.market.label} ({item.market.code})</p><p className="mt-2 text-sm">{CHECK_STATUS[item.reviewStatus]} · Next: {item.nextActorName}</p></li>)}</ul> : <p className="mt-3 text-muted-foreground">No checklist items are currently assigned to you for review.</p>}<p className="mt-4 text-sm text-muted-foreground">Reviewer access applies to explicitly assigned items. Other shop information stays in its existing workspace permissions.</p></section>}
  </main>;
}
export default function ShopChecksPage(props: { params: Promise<{ workspaceId: string }> }) { return <Suspense fallback={<p role="status" className="p-6">Loading shop checks…</p>}><ShopChecks {...props} /></Suspense>; }
