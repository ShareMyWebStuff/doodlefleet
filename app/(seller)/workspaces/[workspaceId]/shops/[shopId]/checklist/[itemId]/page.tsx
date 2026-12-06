import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChecklistActionForm } from "@/components/shop-checklists/forms";
import { ChecklistDetails, ChecklistVersionDocument, ProviderDestination, CheckTime, checklistLink, checklistPath } from "@/components/shop-checklists/document";
import { ChecklistEditor } from "@/components/shop-checklists/editor";
import { CHECK_ITEMS, CHECK_STATUS } from "@/components/shop-checklists/labels";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getShopChecklistService } from "@/lib/workspaces/shop-checklist-runtime";

export const metadata = { title: "Shop checklist review | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; shopId: string; itemId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const card = "min-w-0 rounded-xl border bg-card p-5 sm:p-6";
async function ChecklistItem({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, shopId, itemId } = await params;
  const query = await searchParams;
  const version = query.version === undefined ? undefined : Number(query.version);
  const historyPage = query.historyPage === undefined ? undefined : Number(query.historyPage);
  if (Array.isArray(query.version) || Array.isArray(query.historyPage) || version !== undefined && (!Number.isSafeInteger(version) || version < 1) || historyPage !== undefined && (!Number.isSafeInteger(historyPage) || historyPage < 1 || historyPage > 1_000_000)) notFound();
  const data = await (async () => {
    try { return await getShopChecklistService().getItem(user, workspaceId, shopId, itemId, { ...(version !== undefined ? { version } : {}), ...(historyPage !== undefined ? { historyPage } : {}) }); }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
  })();
  const path = checklistPath(workspaceId, shopId) + "/" + itemId;
  const selected = data.selectedVersion;
  const accepted = data.currentAcceptedVersion;
  const current = selected?.sourceRevision === data.item.revision;
  const definition = CHECK_ITEMS[data.item.sourceId];
  const historyHref = (page: number) => path + "?" + new URLSearchParams({ ...(selected ? { version: String(selected.version) } : {}), historyPage: String(page) }).toString();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={checklistPath(workspaceId, shopId) + "?market=" + data.market.code} prefetch={false} className={checklistLink}>Back to this shop’s checklist</Link><p className="mt-4 text-sm font-medium text-primary">Work · Shop checks</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{data.item.sourceId} · {data.item.title}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Shop: {data.shop.name}</p><p className="mt-2 font-medium">Market: {data.market.label} ({data.market.code})</p><p className="mt-2 text-sm [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-4 text-muted-foreground">{definition?.action}</p>
    <div className="mt-5 grid gap-5 sm:grid-cols-2"><section className={card}><h2 className="text-xl font-semibold">What is outstanding</h2><p className="mt-3 text-sm">{CHECK_STATUS[data.summary.reviewStatus]}</p><p className="mt-3 text-sm [overflow-wrap:anywhere]">Responsible reviewer: {data.item.reviewer?.name ?? "The merchant must name a reviewer."}</p><p className="mt-3 text-sm [overflow-wrap:anywhere]">Next: {data.summary.nextActorName}</p>{data.summary.reviewerUnavailable && <p className="mt-3 text-sm text-destructive">The assigned reviewer no longer has review access. The merchant needs to choose a current reviewer and send a fresh version for review.</p>}</section>
      <section className={card}><h2 className="text-xl font-semibold">Retained acceptance</h2>{accepted ? <><p className="mt-3 text-sm">Version {accepted.version}{accepted.sourceRevision === data.item.revision ? " covers the current record." : " is retained history and does not cover the changed record."}</p>{accepted.snapshot.sourceId === "04.05" && <p className="mt-3 text-sm [overflow-wrap:anywhere]">Returns policy: {accepted.snapshot.details.returnsPolicyVersion ?? "Not applicable or not recorded"}</p>}<Link href={path + "?version=" + accepted.version} prefetch={false} className={checklistLink}>Open accepted version {accepted.version}</Link></> : <p className="mt-3 text-sm text-muted-foreground">No version has been accepted by a reviewer.</p>}</section></div>
    {selected ? <section className={card + " mt-5"} aria-labelledby="submitted-check-heading"><h2 id="submitted-check-heading" className="text-2xl font-semibold">Submitted version {selected.version} · {CHECK_STATUS[selected.status]}</h2>{!current && <p role="status" className="mt-4 rounded-lg border p-4 text-sm">The merchant record has changed. This retained version cannot approve the changed record. {data.latestVersion ? `Latest submitted version: ${data.latestVersion}.` : "A fresh completion is needed."}</p>}
      <ChecklistVersionDocument version={selected} />
      {data.permissions.canDecide && current && selected.status === "pending" && <section className="mt-6 border-t pt-5"><h3 className="text-xl font-semibold">Decide on this shop, market and version</h3><p className="mt-3 font-medium [overflow-wrap:anywhere]">{selected.snapshot.shop.name} · {selected.snapshot.market.label} ({selected.snapshot.market.code}) · Version {selected.version}</p><p className="mt-3 text-sm text-muted-foreground">Acceptance applies to the exact information and policy versions above. It does not authorise a marketplace connection.</p><ChecklistActionForm key={"decide:" + selected.version} workspaceId={workspaceId} shopId={shopId} itemId={itemId} action="decide" meta={{ version: selected.version }} label="Record reviewer decision" decisions fields={[{ name: "comments", label: "Reviewer comments (required for requested changes)", type: "textarea" }]} /></section>}
      {data.permissions.canEdit && <Link href={path} prefetch={false} className={checklistLink + " mt-5"}>Open merchant working record</Link>}
    </section> : <section className={card + " mt-5"}><h2 className="text-xl font-semibold">Not reported complete yet</h2><p className="mt-3 text-sm text-muted-foreground">The merchant can save an incomplete record before making a dated report for the named reviewer.</p></section>}
    {data.permissions.canEdit && version === undefined && <ChecklistEditor data={data} workspaceId={workspaceId} />}
    {!data.permissions.canEdit && !selected && <section className={card + " mt-5"}><h2 className="text-xl font-semibold">Assigned working record</h2><ChecklistDetails sourceId={data.item.sourceId} details={data.item.details} /><ProviderDestination service={data.item.externalService} url={data.item.externalUrl} /></section>}
    <section className={card + " mt-6"} aria-labelledby="check-history-heading"><h2 id="check-history-heading" className="text-xl font-semibold">Completion and decision history</h2>{data.history.records.length ? <ol className="mt-3 divide-y">{data.history.records.map((record) => <li key={record.version} className="flex flex-wrap items-center justify-between gap-3 py-3"><Link href={path + "?version=" + record.version} prefetch={false} className={checklistLink}>Version {record.version} · {CHECK_STATUS[record.status]}</Link><span className="text-xs text-muted-foreground"><CheckTime value={record.recordedAt} /></span></li>)}</ol> : <p className="mt-3 text-sm text-muted-foreground">Dated merchant reports and reviewer decisions will be retained here.</p>}<nav aria-label="Checklist history pages" className="mt-4 flex flex-wrap gap-5">{data.history.page > 1 && <Link href={historyHref(data.history.page - 1)} prefetch={false} className={checklistLink}>Newer versions</Link>}{data.history.page * data.history.pageSize < data.history.total && <Link href={historyHref(data.history.page + 1)} prefetch={false} className={checklistLink}>Older versions</Link>}</nav></section>
    <p className="mt-6 text-sm text-muted-foreground">Use names, responsibilities and short non-sensitive references. Passwords, recovery codes, identity documents and full banking details stay outside this checklist.</p>
  </main>;
}
export default function ChecklistItemPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading checklist review…</p>}><ChecklistItem {...props} /></Suspense>; }
