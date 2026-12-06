import { randomUUID } from "node:crypto";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PlanChangeForm, PlanDecisionForm, PlanDraftForm, PlanSubmitForm } from "@/components/service-plans/forms";
import { PLAN_STATUS_LABELS } from "@/components/service-plans/labels";
import { planMoney, PlanTerms } from "@/components/service-plans/terms";
import { ServicePlanError } from "@/lib/service-plans/access";
import { TERM_FIELDS, type ServicePlanTerms } from "@/lib/service-plans/policy";
import { requireServicePlanPage } from "@/lib/service-plans/pages";
import { getServicePlanService } from "@/lib/service-plans/runtime";

export const metadata = { title: "Service plan | DoodleFleet", robots: { index: false, follow: false } };
type Search = Record<string, string | string[] | undefined>;
type Props = { params: Promise<{ engagementId: string }>; searchParams: Promise<Search> };
const card = "min-w-0 rounded-xl border bg-card p-5 text-card-foreground sm:p-6";
const textLink = "inline-flex min-h-11 items-center text-primary underline underline-offset-4 [overflow-wrap:anywhere]";
const paragraph = "whitespace-pre-wrap [overflow-wrap:anywhere]";
function timestamp(date: Date) { return <time dateTime={date.toISOString()}>{date.toISOString().replace("T", " ").slice(0, 19)} UTC</time>; }

async function ServicePlan({ params, searchParams }: Props) {
  const { user } = await requireServicePlanPage();
  const { engagementId } = await params;
  const query = await searchParams;
  const version = query.version === undefined ? undefined : Number(query.version);
  const historyPage = query.historyPage === undefined ? undefined : Number(query.historyPage);
  if (version !== undefined && (!Number.isSafeInteger(version) || version < 1)) notFound();
  if (historyPage !== undefined && (!Number.isSafeInteger(historyPage) || historyPage < 1 || historyPage > 1_000_000)) notFound();
  const data = await (async () => {
    try {
      return await getServicePlanService().get(user, engagementId, {
        ...(version !== undefined ? { version } : {}),
        ...(historyPage !== undefined ? { historyPage } : {}),
      });
    } catch (error) {
      if (error instanceof ServicePlanError && [403, 404].includes(error.status)) notFound();
      throw error;
    }
  })();
  const basePath = "/work/service-plan/" + encodeURIComponent(engagementId);
  const versionHref = (version: number) => basePath + "?version=" + version;
  const selected = data.selectedVersion;
  const agreed = data.currentAcceptedVersion;
  const latestSelected = !selected || selected.version === data.latestVersion;
  const emptyTerms = Object.fromEntries(TERM_FIELDS.map((name) => [name, null])) as ServicePlanTerms;
  const queueHref = data.role === "merchant" && data.engagement.workspaceId ? "/work/service-plan?workspace=" + encodeURIComponent(data.engagement.workspaceId) : "/work/service-plan";
  const historyHref = (page: number) => basePath + "?" + new URLSearchParams({ ...(selected ? { version: String(selected.version) } : {}), historyPage: String(page) }).toString();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <Link prefetch={false} href={queueHref} className={textLink}>Back to service plans</Link>
    <p className="mt-3 text-sm font-medium text-primary">Work</p><h1 className="mt-2 text-3xl font-semibold">Service plan</h1>
    <p className="mt-3 text-lg font-medium [overflow-wrap:anywhere]">Merchant: {data.engagement.merchant.name}</p>
    <p className="mt-2 font-medium [overflow-wrap:anywhere]">Workspace: {data.engagement.workspaceName ?? "Awaiting merchant workspace"}</p>
    <p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">Engagement {data.engagement.id}</p>
    <dl className="mt-5 grid gap-3 rounded-xl border bg-card p-5 text-sm sm:grid-cols-2"><div><dt className="text-muted-foreground">Assigned representative</dt><dd className="mt-1 font-medium [overflow-wrap:anywhere]">{data.engagement.representative?.name ?? "Not assigned"}</dd></div><div><dt className="text-muted-foreground">Named merchant decision-maker</dt><dd className="mt-1 font-medium [overflow-wrap:anywhere]">{data.engagement.merchant.name} · {data.engagement.merchant.email}</dd></div></dl>

    <section aria-labelledby="next-heading" className="mt-5 rounded-xl border border-primary/30 bg-card p-5">
      <h2 id="next-heading" className="text-lg font-semibold">Next action</h2>
      <p className="mt-2 [overflow-wrap:anywhere]">{data.nextActor ? <><strong>{data.nextActor.name}</strong> — {data.nextActor.role === "merchant" ? "review the submitted version and record your decision." : data.changes.some((change) => change.status === "open") ? "review the out-of-scope request and prepare revised terms." : "prepare and submit the service terms."}</> : agreed ? "No action needed. The current agreement is available below." : "A service representative must be assigned to this engagement."}</p>
      {!data.engagement.merchant.id && <p className="mt-3 text-sm text-muted-foreground">The named merchant must redeem their PP-007 invitation before they can decide. Invitation redemption does not accept a service plan.</p>}
    </section>
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-3">
      <section className={card + " lg:col-span-1"} aria-labelledby="current-heading"><h2 id="current-heading" className="text-xl font-semibold">Current agreement</h2>
        {agreed ? <div className="mt-4 space-y-3"><p className="font-semibold">Version {agreed.version} is in force</p><dl className="space-y-3 text-sm"><div><dt className="text-muted-foreground">Included listings</dt><dd>{agreed.terms.listingAllowance}</dd></div><div><dt className="text-muted-foreground">Revisions per listing</dt><dd>{agreed.terms.revisionAllowance}</dd></div><div><dt className="text-muted-foreground">Advertising spending limit</dt><dd>{planMoney(agreed.terms.advertisingSpendLimitAmount, agreed.terms.currency)}</dd></div><div><dt className="text-muted-foreground">Service fee</dt><dd>{planMoney(agreed.terms.feeAmount, agreed.terms.currency)}</dd></div></dl><Link href={versionHref(agreed.version)} prefetch={false} className={textLink}>Open agreed version {agreed.version}</Link><p className="text-sm text-muted-foreground">It stays in force while proposed changes are reviewed.</p></div>
          : <p className="mt-4 text-muted-foreground">No agreed version. Saving or submitting a draft does not record merchant acceptance.</p>}
      </section>
      <section className={card + " lg:col-span-2"} aria-labelledby="version-heading">
        <h2 id="version-heading" className="text-xl font-semibold">{selected ? "Version " + selected.version + " · " + (PLAN_STATUS_LABELS[selected.status] ?? selected.status) : "No plan prepared yet"}</h2>
        {selected && !latestSelected && <p role="status" className="mt-4 rounded-lg bg-muted p-4 text-sm">You are viewing version {selected.version}. The latest working version is {data.latestVersion}. <Link href={basePath} prefetch={false} className="text-primary underline underline-offset-4">Open the latest version</Link>.</p>}
        {selected ? <>
          <p className="mt-3 text-sm text-muted-foreground">Saved {timestamp(selected.updatedAt)}.{selected.status === "draft" ? " These terms have not been submitted for agreement." : " The submitted terms below are retained as this exact version."}</p>
          {selected.submitted && <div className="mt-4 border-l-2 border-primary pl-4"><p className="text-sm font-medium">Submitted by {selected.submitted.actorName} · {timestamp(selected.submitted.createdAt)}</p><p className={"mt-2 text-sm " + paragraph}>{selected.submitted.evidence}</p></div>}
          {selected.decision && <div className="mt-4 rounded-lg bg-muted p-4"><p className="font-medium">{selected.decision.decision === "accepted" ? "Accepted" : "Changes requested"} by {selected.decision.actorName}</p><p className="mt-1 text-xs text-muted-foreground">{timestamp(selected.decision.createdAt)}</p><p className={"mt-3 " + paragraph}>{selected.decision.evidence}</p></div>}
          <PlanTerms terms={selected.terms} />
          {data.permissions.canDecide && selected.status === "pending" && latestSelected && <section className="mt-6 border-t pt-5"><h3 className="text-lg font-semibold">Your decision on version {selected.version}</h3><PlanDecisionForm key={selected.version} engagementId={engagementId} version={selected.version} /></section>}
          {data.permissions.canPrepare && selected.status === "draft" && latestSelected && <section className="mt-6 border-t pt-5"><h3 className="text-lg font-semibold">Offer this exact version</h3><PlanSubmitForm key={selected.version + ":" + selected.editRevision} engagementId={engagementId} version={selected.version} editRevision={selected.editRevision} /></section>}
        </> : <p className="mt-4 text-muted-foreground">The assigned representative can save incomplete terms, then submit a complete version for merchant review.</p>}
      </section>
    </div>

    {data.permissions.canPrepare && latestSelected && <section className={card + " mt-5"} aria-labelledby="prepare-heading"><h2 id="prepare-heading" className="text-xl font-semibold">{selected && selected.status !== "draft" ? "Prepare revised terms" : "Prepare service terms"}</h2><p className="mt-3 max-w-prose text-sm text-muted-foreground">{selected?.status === "pending" ? "Saving changed terms supersedes the pending review and starts a new draft version." : selected?.status === "accepted" ? "Start a new version while the current agreement stays in force." : "Save your progress, then submit a complete version when it is ready."}</p>
      <PlanDraftForm key={(selected?.version ?? "new") + ":" + (selected?.editRevision ?? 0)} engagementId={engagementId} baseVersion={selected?.version ?? null} editRevision={selected?.editRevision ?? null} terms={selected?.terms ?? emptyTerms} changeRequestId={selected?.changeRequestId ?? null} changes={data.changes} />
    </section>}
    <section className={card + " mt-5"} aria-labelledby="changes-heading"><h2 id="changes-heading" className="text-xl font-semibold">Out-of-scope requests</h2>
      {data.changes.length ? <ul className="mt-4 divide-y">{data.changes.map((change) => <li key={change.id} className="py-5"><h3 className={"font-semibold " + paragraph}>{change.proposedWork}</h3><p className="mt-2 text-xs text-muted-foreground">{change.actorName} · {timestamp(change.createdAt)} · Based on agreed version {change.baseVersion}</p><dl className="mt-4 space-y-3 text-sm"><div><dt className="text-muted-foreground">Fees</dt><dd className={paragraph}>{change.feeEffect}</dd></div><div><dt className="text-muted-foreground">Allowances</dt><dd className={paragraph}>{change.allowanceEffect}</dd></div><div><dt className="text-muted-foreground">Dates</dt><dd className={paragraph}>{change.dateEffect}</dd></div></dl><p className="mt-3 text-sm">{change.status === "accepted" && change.acceptedVersion ? <>Agreed in <Link href={versionHref(change.acceptedVersion)} prefetch={false} className="text-primary underline underline-offset-4">version {change.acceptedVersion}</Link>.</> : "Open — the existing agreement remains current."}</p></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No extra work requested.</p>}
      {data.permissions.canRaiseChange && agreed && <details className="mt-5 border-t pt-4"><summary className="cursor-pointer py-2 font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-4">Raise an out-of-scope request</summary><PlanChangeForm key={agreed.version + ":" + data.changes.length} engagementId={engagementId} baseVersion={agreed.version} requestKey={randomUUID()} /></details>}
    </section>
    <section className={card + " mt-5"} aria-labelledby="history-heading"><h2 id="history-heading" className="text-xl font-semibold">Version history</h2>
      {data.history.records.length ? <ol className="mt-3 divide-y">{data.history.records.map((version) => <li key={version.version} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 py-3"><Link href={versionHref(version.version)} prefetch={false} className={textLink}>Version {version.version} · {PLAN_STATUS_LABELS[version.status] ?? version.status}{agreed?.version === version.version ? " · Current agreement" : ""}</Link><span className="text-xs text-muted-foreground">{timestamp(version.updatedAt)}</span></li>)}</ol> : <p className="mt-3 text-sm text-muted-foreground">Submitted and agreed versions will remain available here.</p>}
      <nav aria-label="Plan history pages" className="mt-4 flex flex-wrap items-center gap-5">{data.history.page > 1 && <Link href={historyHref(data.history.page - 1)} prefetch={false} className={textLink}>Newer versions</Link>}{data.history.page * data.history.pageSize < data.history.total && <Link href={historyHref(data.history.page + 1)} prefetch={false} className={textLink}>Older versions</Link>}</nav>
    </section>
    {data.role === "merchant" && data.engagement.workspaceId && <Link href="/dashboard" prefetch={false} className={textLink + " mt-5"}>Return to personal Home</Link>}
  </main>;
}

export default function ServicePlanPage(props: Props) {
  return <Suspense fallback={<p role="status" className="p-6">Loading service plan…</p>}><ServicePlan {...props} /></Suspense>;
}
