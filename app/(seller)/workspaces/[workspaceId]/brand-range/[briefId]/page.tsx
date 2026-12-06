import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BriefActionForm } from "@/components/briefs/forms";
import { BriefDocument, BriefTime, IssueSummary, briefLink, briefText } from "@/components/briefs/document";
import { BriefEditor, BriefWork } from "@/components/briefs/editor";
import { BRIEF_CONTENT_LABELS, BRIEF_STATUS_LABELS } from "@/components/briefs/labels";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { getBriefService } from "@/lib/workspaces/brief-runtime";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Brand and range brief | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; briefId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const card = "min-w-0 rounded-xl border bg-card p-5 sm:p-6";

async function Brief({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, briefId } = await params;
  const query = await searchParams;
  const requestedVersion = query.version === undefined ? undefined : Number(query.version);
  const historyPage = query.historyPage === undefined ? undefined : Number(query.historyPage);
  if (requestedVersion !== undefined && (!Number.isSafeInteger(requestedVersion) || requestedVersion < 1)) notFound();
  if (historyPage !== undefined && (!Number.isSafeInteger(historyPage) || historyPage < 1 || historyPage > 1_000_000)) notFound();
  const data = await (async () => {
    try { return await getBriefService().get(user, workspaceId, briefId, { ...(requestedVersion !== undefined ? { version: requestedVersion } : {}), ...(historyPage !== undefined ? { historyPage } : {}) }); }
    catch (error) { if (error instanceof WorkspaceAccessError && [403, 404].includes(error.status)) notFound(); throw error; }
  })();
  const path = "/workspaces/" + workspaceId + "/brand-range/" + briefId;
  const versionHref = (number: number) => path + "?version=" + number;
  const selected = data.selectedVersion;
  const accepted = data.currentAcceptedVersion;
  const openIssues = data.issues.filter((issue) => issue.status !== "completed");
  const fresh = selected?.sourceRevision === data.brief.editRevision;
  const historyHref = (page: number) => path + "?" + new URLSearchParams({ ...(selected ? { version: String(selected.version) } : {}), historyPage: String(page) }).toString();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <Link href={"/workspaces/" + workspaceId + "/brand-range"} prefetch={false} className={briefLink}>Back to Brand and range</Link>
    <Link href={"/workspaces/" + workspaceId + "/brand-range/guide"} prefetch={false} className={briefLink + " ml-5"}>Open merchant brand guide</Link>
    <p className="mt-3 text-sm font-medium text-primary">Work · Brand and range</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{selected && requestedVersion !== undefined ? selected.snapshot.title : data.brief.title}</h1>
    <p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-2 text-sm text-muted-foreground">Working brief updated <BriefTime value={data.brief.updatedAt} /></p>
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-3">
      <section className={card} aria-labelledby="accepted-heading"><h2 id="accepted-heading" className="text-xl font-semibold">Accepted wording</h2>
        {accepted ? <div className="mt-4 space-y-3"><p className="font-semibold">Version {accepted.version}</p><p className={"text-sm " + briefText}>Palette: {accepted.snapshot.content.palette ?? "Not recorded"}</p><p className="text-xs text-muted-foreground">Submitted <BriefTime value={accepted.submittedAt} /></p><Link href={versionHref(accepted.version)} prefetch={false} className={briefLink}>Open accepted version {accepted.version}</Link></div> : <p className="mt-4 text-sm text-muted-foreground">No version has been accepted yet.</p>}
        <p className="mt-4 text-sm text-muted-foreground">Acceptance records the submitted wording and stated scope. It does not close missing assets, unresolved rights or open decisions.</p>
      </section>
      <section className={card + " lg:col-span-2"} aria-labelledby="review-summary-heading"><h2 id="review-summary-heading" className="text-xl font-semibold">Review summary</h2>
        <p className="mt-3 text-sm">{selected ? BRIEF_STATUS_LABELS[selected.status] : "Working draft — not submitted"}</p>
        {selected && <p className="mt-2 text-sm [overflow-wrap:anywhere]">Named reviewer: <strong>{selected.reviewer.name}</strong></p>}
        <p className="mt-3 font-medium">{openIssues.length} {openIssues.length === 1 ? "item remains" : "items remain"} open now</p>
        {openIssues.length ? <ul>{openIssues.map((issue) => <li key={issue.id}><p className="mt-4 text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">{issue.rangeItemTitle ?? "Overall brief"}</p><IssueSummary issue={issue} /></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No unresolved work is currently recorded.</p>}
      </section>
    </div>
    {selected ? <section className={card + " mt-5"} aria-labelledby="snapshot-heading"><div className="flex flex-wrap items-center justify-between gap-3"><h2 id="snapshot-heading" className="text-2xl font-semibold">Version {selected.version} · {BRIEF_STATUS_LABELS[selected.status]}</h2>{data.permissions.canEdit && <Link href={path} prefetch={false} className={briefLink}>Open working brief</Link>}</div>
      <p className="mt-3 text-sm text-muted-foreground">Submitted by {selected.submittedBy.name} · <BriefTime value={selected.submittedAt} /></p>
      <p className={"mt-3 " + briefText}>{selected.changeSummary}</p>
      <div className="mt-4 rounded-lg bg-muted p-4"><h3 className="font-semibold">What acceptance covers</h3><p className={"mt-2 text-sm " + briefText}>{selected.scope}</p><p className="mt-3 text-sm text-muted-foreground">Outstanding work below stays separate from this decision.</p></div>
      {(!fresh || selected.version !== data.latestVersion || selected.status === "superseded") && <p role="status" className="mt-4 rounded-lg border border-primary/30 p-4 text-sm">This is a retained version. {data.latestVersion !== selected.version ? <>The latest submitted version is {data.latestVersion}. <Link href={path} prefetch={false} className="text-primary underline underline-offset-4">Open the latest brief</Link>.</> : <>The working brief has newer changes or this review is no longer current. {data.permissions.canEdit ? "Submit a new dated version before it can be accepted." : "The editor must submit a current version for review."}</>}</p>}
      {selected.decision && <div className="mt-4 border-l-2 border-primary pl-4"><p className="font-medium">{selected.decision.decision === "accepted" ? "Accepted" : "Changes requested"} by {selected.decision.actorName}</p><p className="mt-1 text-xs text-muted-foreground"><BriefTime value={selected.decision.createdAt} /></p><p className={"mt-3 " + briefText}>{selected.decision.comments || "No additional comments."}</p></div>}
      {selected.changesSincePrevious.length > 0 && <section className="mt-5 rounded-lg border p-4"><h3 className="font-semibold">Changes since the previous submission</h3><dl className="mt-3 space-y-4">{selected.changesSincePrevious.map((change, index) => <div key={index}><dt className="font-medium [overflow-wrap:anywhere]">{BRIEF_CONTENT_LABELS[change.field as keyof typeof BRIEF_CONTENT_LABELS] ?? change.field}</dt><dd className={"mt-2 text-sm " + briefText}><span className="font-medium">Before: </span>{change.before || "Not recorded"}<br /><span className="font-medium">Proposed: </span>{change.after || "Not recorded"}</dd></div>)}</dl></section>}
      <BriefDocument snapshot={selected.snapshot} workspaceId={workspaceId} currentIssues={data.issues} availableDraftIds={data.rangeItems.flatMap((item) => item.listing ? [item.listing.id] : [])} />
      {selected.snapshot.outstandingItems.filter((issue) => issue.rangeItemId === null).length > 0 && <section className="mt-6 border-t pt-4"><h3 className="font-semibold">Overall brief work outstanding at submission</h3>{selected.snapshot.outstandingItems.filter((issue) => issue.rangeItemId === null).map((issue) => <IssueSummary key={issue.id} issue={issue} />)}</section>}
      {data.permissions.canDecide && selected.status === "pending" && fresh && <section className="mt-6 border-t pt-5"><h3 className="text-xl font-semibold">Decide on this exact version</h3><BriefActionForm key={"decide:" + selected.version} workspaceId={workspaceId} briefId={briefId} action="decide" meta={{ version: selected.version }} label="Record decision" decisions fields={[{ name: "comments", label: "Comments (required when requesting changes)", type: "textarea", help: "Acceptance covers the wording and scope above. Any unresolved licence or asset remains outstanding." }]} /></section>}
      {data.permissions.canAuthorize && selected.status === "pending" && fresh && <details className="mt-5 border-t pt-4"><summary className="cursor-pointer py-2 font-medium text-primary">Authorise a named reviewer for this version</summary><BriefActionForm key={"authorize:" + selected.version + ":" + selected.reviewer.id} workspaceId={workspaceId} briefId={briefId} action="authorize" meta={{ version: selected.version }} label="Authorise reviewer" fields={[{ name: "reviewerId", label: "Reviewer", type: "select", value: selected.reviewer.id, required: true, options: data.options.reviewers.map((person) => ({ value: person.id, label: person.name + " (" + person.role + ")" })) }]} /></details>}
    </section> : <section className={card + " mt-5"}><h2 className="text-xl font-semibold">No dated submission yet</h2><p className="mt-3 text-muted-foreground">The editor can save an incomplete draft, add range items and research, then choose a named reviewer and submit a dated version.</p></section>}
    {data.permissions.canEdit && requestedVersion === undefined && <BriefEditor data={data} workspaceId={workspaceId} />}
    {data.permissions.canEdit && requestedVersion !== undefined && <Link href={path} prefetch={false} className={briefLink + " mt-5"}>Return to the working brief to make changes</Link>}
    <BriefWork data={data} workspaceId={workspaceId} />
    <section className={card + " mt-6"} aria-labelledby="history-heading"><h2 id="history-heading" className="text-xl font-semibold">Dated version history</h2>{data.history.records.length ? <ol className="mt-3 divide-y">{data.history.records.map((version) => <li key={version.version} className="flex flex-wrap items-center justify-between gap-3 py-3"><Link href={versionHref(version.version)} prefetch={false} className={briefLink}>Version {version.version} · {BRIEF_STATUS_LABELS[version.status]}{accepted?.version === version.version ? " · Accepted wording" : ""}</Link><span className="text-xs text-muted-foreground"><BriefTime value={version.submittedAt} /></span></li>)}</ol> : <p className="mt-3 text-sm text-muted-foreground">Submitted versions and their decisions will remain available here.</p>}
      <nav aria-label="Brief history pages" className="mt-4 flex flex-wrap gap-5">{data.history.page > 1 && <Link href={historyHref(data.history.page - 1)} prefetch={false} className={briefLink}>Newer versions</Link>}{data.history.page * data.history.pageSize < data.history.total && <Link href={historyHref(data.history.page + 1)} prefetch={false} className={briefLink}>Older versions</Link>}</nav>
    </section>
  </main>;
}
export default function BriefPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading brand and range brief…</p>}><Brief {...props} /></Suspense>; }
