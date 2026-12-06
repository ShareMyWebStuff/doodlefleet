import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChecklistActionForm } from "@/components/shop-checklists/forms";
import { checklistLink, checklistPath } from "@/components/shop-checklists/document";
import { CHECK_ITEMS, CHECK_STATUS } from "@/components/shop-checklists/labels";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { SHOP_CHECKLIST_COMMON_MARKETS } from "@/lib/workspaces/shop-checklist-policy";
import { getShopChecklistService } from "@/lib/workspaces/shop-checklist-runtime";

export const metadata = { title: "Shop ownership and policy checklist | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; shopId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function ShopChecklist({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, shopId } = await params;
  const query = await searchParams;
  if (Array.isArray(query.market)) notFound();
  const data = await (async () => {
    try { return await getShopChecklistService().getShop(user, workspaceId, shopId, query.market ? { market: query.market } : {}); }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
  })();
  const path = checklistPath(workspaceId, shopId);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/shop-checklists`} prefetch={false} className={checklistLink}>Back to Shop checks</Link><h1 className="mt-4 text-3xl font-semibold [overflow-wrap:anywhere]">{data.shop.name} — ownership and policy checklist</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-2 font-medium">Market: {data.market ? `${data.market.label} (${data.market.code})` : "Choose a sales market"}</p>
    <p className="mt-4 max-w-prose text-muted-foreground">The merchant performs external actions on the relevant provider’s website and records a date and short evidence reference here. Reviewer acceptance is a separate decision. This checklist does not authorise a marketplace connection.</p>
    {data.markets.length > 0 && <nav aria-label="Shop sales markets" className="my-6 flex flex-wrap gap-3">{data.markets.map((market) => <Link key={market.code} href={path + "?market=" + market.code} prefetch={false} aria-current={market.code === data.market?.code ? "page" : undefined} className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm hover:bg-accent aria-[current]:border-primary aria-[current]:bg-accent">{market.label}</Link>)}</nav>}
    <section className="mt-6 rounded-xl border bg-card p-5 sm:p-6"><h2 className="text-xl font-semibold">{data.canManage ? "Merchant actions and reviews" : "Your assigned items"}</h2>{data.items.length ? <ul className="mt-4 divide-y">{data.items.map((item) => <li key={item.id} className="py-5"><Link href={path + "/" + item.id} prefetch={false} className={checklistLink}>{item.sourceId} · {item.title}</Link><p className="mt-2 text-sm text-muted-foreground">{CHECK_ITEMS[item.sourceId]?.action}</p><p className="mt-3 text-sm">Merchant report: {item.merchantDisposition === "not_applicable" ? "Not applicable" : item.merchantDisposition === "completed" ? "Completed" : "Outstanding"}{item.completionDate ? " · " + item.completionDate : ""}</p><p className="mt-2 text-sm">Review: <strong>{CHECK_STATUS[item.reviewStatus]}</strong></p><p className="mt-2 text-sm [overflow-wrap:anywhere]">Next person: {item.nextActorName}</p><p className="mt-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">Responsible reviewer: {item.reviewer?.name ?? "Merchant must name a reviewer"}</p>{item.reviewerUnavailable && <p className="mt-2 text-sm text-destructive">Reviewer access unavailable — merchant reassignment needed.</p>}{item.currentAcceptedVersion !== null && item.reviewStatus !== "accepted" && <p className="mt-2 text-xs text-muted-foreground">Earlier acceptance remains in history; it does not cover the changed working record.</p>}</li>)}</ul> : <p className="mt-4 text-muted-foreground">{data.canManage ? "No checklist has been opened for this market yet. Choose the market below to create its six items." : "No items in this shop and market are assigned to you."}</p>}</section>
    {data.canManage && <section className="mt-6 max-w-2xl rounded-xl border bg-card p-5 sm:p-6"><h2 className="text-xl font-semibold">Open or add a sales market</h2><p className="mt-3 text-sm text-muted-foreground">Opening an existing market keeps its evidence, assignments and decisions. Each shop has its own checklist.</p><ChecklistActionForm workspaceId={workspaceId} shopId={shopId} action="initialize" label="Open market checklist" fields={[{ name: "market", label: "Sales market country code", value: data.market?.code ?? "GB", required: true, maxLength: 2, suggestions: SHOP_CHECKLIST_COMMON_MARKETS.map((market) => ({ value: market.code, label: market.label })), help: "For example GB for the United Kingdom or US for the United States. UK is also accepted." }]} /></section>}
  </main>;
}
export default function ShopChecklistPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading shop checklist…</p>}><ShopChecklist {...props} /></Suspense>; }
