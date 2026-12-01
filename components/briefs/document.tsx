import Link from "next/link";
import type { BriefContent } from "@/lib/workspaces/brief-policy";
import type { createBriefService } from "@/lib/workspaces/briefs";
import { BRIEF_CONTENT_LABELS, BRIEF_SECTIONS, FINDING_LABELS, ISSUE_KIND_LABELS } from "@/components/briefs/labels";
import { TASK_STATUS_LABELS, type TaskStatus } from "@/lib/workspaces/task-policy";

export type BriefData = Awaited<ReturnType<ReturnType<typeof createBriefService>["get"]>>;
type Snapshot = NonNullable<BriefData["selectedVersion"]>["snapshot"];
export const briefText = "whitespace-pre-wrap [overflow-wrap:anywhere]";
export const briefLink = "inline-flex min-h-11 items-center text-primary underline underline-offset-4 [overflow-wrap:anywhere]";
export function BriefTime({ value }: { value: Date | string }) {
  const date = new Date(value);
  return <time dateTime={date.toISOString()}>{date.toISOString().replace("T", " ").slice(0, 19)} UTC</time>;
}
export function BriefSource({ source, url }: { source: string | null; url: string | null }) {
  return <>{source && <p className={"mt-2 text-sm text-muted-foreground " + briefText}>Source: {source}</p>}{url && <a href={url} target="_blank" rel="noopener noreferrer" className={briefLink}>Open source</a>}</>;
}
export function IssueSummary({ issue }: { issue: Snapshot["outstandingItems"][number] | BriefData["issues"][number] }) {
  return <div className="mt-3 rounded-lg border border-primary/20 p-3 text-sm"><p className="font-medium [overflow-wrap:anywhere]">{ISSUE_KIND_LABELS[issue.kind] ?? issue.kind}: {issue.title}</p><p className="mt-2 [overflow-wrap:anywhere]">Responsible: {issue.assignee?.name ?? "Unassigned"} · {TASK_STATUS_LABELS[issue.status as TaskStatus] ?? issue.status}</p><p className={"mt-2 " + briefText}>Next action: {issue.nextAction ?? "Not recorded"}</p>{issue.needsReassignment && <p className="mt-2 text-destructive">Access unavailable — needs reassignment.</p>}</div>;
}
export function BriefDocument({ snapshot, workspaceId, currentIssues, availableDraftIds = [] }: {
  snapshot: Snapshot; workspaceId: string; currentIssues?: BriefData["issues"]; availableDraftIds?: string[];
}) {
  const content = snapshot.content as BriefContent;
  return <div className="mt-5 space-y-7">{BRIEF_SECTIONS.map((section, index) => <section key={section.title} aria-labelledby={"brief-section-" + index}>
    <h3 id={"brief-section-" + index} className="text-lg font-semibold">{section.title}</h3>
    <dl className="mt-4 space-y-4">{section.fields.map((name) => <div key={name}><dt className="text-sm text-muted-foreground">{BRIEF_CONTENT_LABELS[name]}</dt><dd className={"mt-1 " + briefText}>{content[name] ?? "Not recorded yet"}</dd></div>)}</dl>
    {index === 0 && <div className="mt-5"><h4 className="font-semibold">Evidence and assumptions</h4>{snapshot.findings.length ? <ul className="mt-3 divide-y">{snapshot.findings.map((finding) => <li key={finding.id} className="py-4"><p className="text-sm font-medium">{FINDING_LABELS[finding.type] ?? finding.type} · {finding.basis === "evidence" ? "Evidence" : "Assumption"}</p><p className={"mt-2 " + briefText}>{finding.statement}</p><BriefSource source={finding.source} url={finding.url} /></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No buyer evidence or assumptions recorded.</p>}</div>}
    {index === 1 && <div className="mt-5"><h4 className="font-semibold">Proposed range</h4>{snapshot.rangeItems.length ? <ul className="mt-3 space-y-4">{snapshot.rangeItems.map((item) => <li key={item.id} className="rounded-lg border p-4">
      <h5 className="font-semibold [overflow-wrap:anywhere]">{item.title}</h5><p className="mt-2 text-sm text-muted-foreground">Launch priority: {item.launchPriority ?? "Not set"}</p><p className={"mt-3 " + briefText}>{item.description ?? "No description yet"}</p>
      <dl className="mt-3 space-y-3 text-sm">{[["Formats", item.formats], ["Variants", item.variants], ["Reasons", item.rationale], ["Sales channels", item.salesChannels ?? content.initialChannels], ["Delivery countries", item.deliveryCountries ?? content.deliveryCountries]].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className={"mt-1 " + briefText}>{value ?? "Not recorded yet"}</dd></div>)}</dl>
      {item.listingId && (availableDraftIds.includes(item.listingId) ? <Link href={"/workspaces/" + workspaceId + "/listings/" + item.listingId} prefetch={false} className={briefLink}>Open linked workspace draft</Link> : <p className="mt-3 text-sm text-muted-foreground">Linked draft is no longer available here.</p>)}
      {snapshot.outstandingItems.filter((issue) => issue.rangeItemId === item.id).map((issue) => <div key={issue.id}><p className="mt-4 text-xs font-semibold text-muted-foreground">Outstanding when submitted</p><IssueSummary issue={issue} /></div>)}
      {currentIssues && currentIssues.filter((issue) => issue.rangeItemId === item.id && issue.status !== "completed").map((issue) => <div key={issue.id}><p className="mt-4 text-xs font-semibold text-muted-foreground">Still outstanding now</p><IssueSummary issue={issue} /></div>)}
    </li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No range items proposed yet.</p>}</div>}
    {index === 2 && <div className="mt-5"><h4 className="font-semibold">Name, domain and handle checks</h4>{snapshot.nameChecks.length ? <ul className="mt-3 divide-y">{snapshot.nameChecks.map((check) => <li key={check.id} className="py-4"><p className="font-medium [overflow-wrap:anywhere]">{check.kind.replaceAll("_", " ")}: {check.value}</p><p className={"mt-2 " + briefText}>{check.result}</p><p className="mt-2 text-xs text-muted-foreground">Checked by {check.checkedByName} · <BriefTime value={check.checkedAt} /></p><BriefSource source={check.source} url={check.url} /></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No checks recorded. A proposed name is not proof of availability.</p>}</div>}
  </section>)}</div>;
}
