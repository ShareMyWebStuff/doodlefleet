import { randomUUID } from "node:crypto";
import Link from "next/link";
import { BriefActionForm, type BriefField } from "@/components/briefs/forms";
import { BriefSource, BriefTime, IssueSummary, briefLink, briefText, type BriefData } from "@/components/briefs/document";
import { BRIEF_CONTENT_LABELS, BRIEF_SECTIONS, FINDING_LABELS, ISSUE_KIND_LABELS } from "@/components/briefs/labels";
import { TASK_STATUS_LABELS } from "@/lib/workspaces/task-policy";

const card = "min-w-0 rounded-xl border bg-card p-5 sm:p-6";
const optionalSource: BriefField[] = [{ name: "source", label: "Source or reference", type: "textarea", rows: 2 }, { name: "url", label: "Source link", type: "url", maxLength: 2048 }];
function rangeFields(data: BriefData, item?: BriefData["rangeItems"][number]): BriefField[] {
  const drafts = data.options.drafts.map((draft) => ({ value: draft.id, label: draft.title }));
  if (item?.listingId && !drafts.some((draft) => draft.value === item.listingId)) drafts.push({ value: item.listingId, label: "Current linked draft (unavailable)" });
  return [
    { name: "title", label: "Product or collection name", value: item?.title, required: true, maxLength: 200 },
    { name: "description", label: "Proposed product or collection", type: "textarea", value: item?.description },
    { name: "launchPriority", label: "Launch priority", type: "number", value: item?.launchPriority, help: "Use 1 for the first priority." },
    { name: "formats", label: "Formats", type: "textarea", value: item?.formats, rows: 2 },
    { name: "variants", label: "Variants", type: "textarea", value: item?.variants, rows: 2 },
    { name: "rationale", label: "Reasons for these product choices", type: "textarea", value: item?.rationale },
    { name: "salesChannels", label: "Item sales channels (optional)", value: item?.salesChannels, help: "Leave blank to use the brief’s initial sales channels." },
    { name: "deliveryCountries", label: "Item delivery countries (optional)", value: item?.deliveryCountries, help: "Leave blank to use the brief’s delivery countries." },
    { name: "listingId", label: "Existing workspace draft (optional)", type: "select", value: item?.listingId ?? "", options: [{ value: "", label: "Proposed item — no listing yet" }, ...drafts], help: "Link a real draft when one exists. Starting a range item does not create a listing." },
  ];
}
function findingFields(finding?: BriefData["findings"][number]): BriefField[] {
  return [
    { name: "type", label: "Research type", type: "select", value: finding?.type ?? "buyer_observation", options: Object.entries(FINDING_LABELS).map(([value, label]) => ({ value, label })) },
    { name: "basis", label: "Evidence or assumption", type: "select", value: finding?.basis ?? "assumption", options: [{ value: "assumption", label: "Assumption" }, { value: "evidence", label: "Evidence" }], help: "Evidence needs a source or link. Keep untested ideas labelled as assumptions." },
    { name: "statement", label: "Observation or comparison", type: "textarea", required: true, value: finding?.statement },
    ...optionalSource.map((field) => ({ ...field, value: finding?.[field.name as "source" | "url"] })),
  ];
}
export function BriefEditor({ data, workspaceId }: { data: BriefData; workspaceId: string }) {
  const common = { workspaceId, briefId: data.brief.id };
  const meta = { editRevision: data.brief.editRevision };
  return <section className="mt-6 space-y-5" aria-labelledby="working-heading">
    <h2 id="working-heading" className="text-2xl font-semibold">Working brief</h2><p className="text-sm text-muted-foreground">Save incomplete ideas as you work. Material changes require a new dated review; previous accepted wording is retained.</p>
    <section className={card}><h3 className="text-xl font-semibold">The three-part brief</h3><BriefActionForm key={"content:" + data.brief.editRevision} {...common} action="save" meta={meta} label="Save working brief" groups={[
      { title: "Brief name", fields: [{ name: "title", label: "Brief name", value: data.brief.title, required: true, maxLength: 200 }] },
      ...BRIEF_SECTIONS.map((section) => ({ title: section.title, fields: section.fields.map((name) => ({ name, label: BRIEF_CONTENT_LABELS[name], type: "textarea" as const, value: data.brief.content[name] })) })),
    ]} /></section>
    <section className={card} aria-labelledby="findings-heading"><h3 id="findings-heading" className="text-xl font-semibold">Audience evidence and assumptions</h3>
      {data.findings.length ? <ul className="mt-4 divide-y">{data.findings.map((finding) => <li key={finding.id} className="py-4"><p className="font-medium">{FINDING_LABELS[finding.type]} · {finding.basis === "evidence" ? "Evidence" : "Assumption"}</p><p className={"mt-2 " + briefText}>{finding.statement}</p><BriefSource source={finding.source} url={finding.url} /><p className="mt-2 text-xs text-muted-foreground">{finding.actorName} · <BriefTime value={finding.createdAt} /></p><details className="mt-3"><summary className="cursor-pointer py-2 font-medium text-primary">Edit research record</summary><BriefActionForm key={finding.id + ":" + data.brief.editRevision} {...common} action="finding" meta={{ ...meta, id: finding.id }} label="Save research record" fields={findingFields(finding)} /></details></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No research recorded yet.</p>}
      <details className="mt-4 border-t pt-3"><summary className="cursor-pointer py-2 font-medium text-primary">Add audience evidence or an assumption</summary><BriefActionForm key={"finding:" + data.brief.editRevision} {...common} action="finding" meta={{ ...meta, id: null }} label="Add research record" fields={findingFields()} /></details>
    </section>
    <section className={card} aria-labelledby="range-heading"><h3 id="range-heading" className="text-xl font-semibold">Opening range</h3><p className="mt-3 text-sm text-muted-foreground">Proposed products are usable before a listing exists.</p>
      {data.rangeItems.length ? <ul className="mt-4 space-y-4">{data.rangeItems.map((item) => <li key={item.id} className="rounded-lg border p-4"><h4 className="font-semibold [overflow-wrap:anywhere]">{item.title}</h4><p className="mt-2 text-sm text-muted-foreground">Launch priority {item.launchPriority ?? "not set"}</p><p className={"mt-2 text-sm " + briefText}>{item.description}</p>{item.listing && <Link href={"/workspaces/" + workspaceId + "/listings/" + item.listing.id} prefetch={false} className={briefLink}>Open linked draft: {item.listing.title}</Link>}
        {data.issues.filter((issue) => issue.rangeItemId === item.id && issue.status !== "completed").map((issue) => <IssueSummary key={issue.id} issue={issue} />)}
        <details className="mt-3"><summary className="cursor-pointer py-2 font-medium text-primary">Edit this range item</summary><BriefActionForm key={item.id + ":" + data.brief.editRevision} {...common} action="range" meta={{ ...meta, id: item.id }} label="Save range item" fields={rangeFields(data, item)} /></details>
      </li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No range items yet.</p>}
      <details className="mt-4 border-t pt-3"><summary className="cursor-pointer py-2 font-medium text-primary">Add a proposed range item</summary><BriefActionForm key={"range:" + data.brief.editRevision} {...common} action="range" meta={{ ...meta, id: null }} label="Add range item" fields={rangeFields(data)} /></details>
    </section>
    <section className={card} aria-labelledby="checks-heading"><h3 id="checks-heading" className="text-xl font-semibold">Brand name, domain and handle checks</h3><p className="mt-3 text-sm text-muted-foreground">Record the check you performed and its source. Your account and the server time are saved with each result.</p>
      {data.nameChecks.length > 0 && <ul className="mt-4 divide-y">{data.nameChecks.map((check) => <li key={check.id} className="py-4"><p className="font-medium [overflow-wrap:anywhere]">{check.value} · {check.kind.replaceAll("_", " ")}</p><p className={"mt-2 " + briefText}>{check.result}</p><p className="mt-2 text-xs text-muted-foreground">{check.checkedByName} · <BriefTime value={check.checkedAt} /></p><BriefSource source={check.source} url={check.url} /></li>)}</ul>}
      <details className="mt-4 border-t pt-3"><summary className="cursor-pointer py-2 font-medium text-primary">Record a name or handle check</summary><BriefActionForm key={"check:" + data.brief.editRevision} {...common} action="check" meta={meta} label="Record check" fields={[
        { name: "kind", label: "Check type", type: "select", value: "name", options: [{ value: "name", label: "Brand name" }, { value: "domain", label: "Domain" }, { value: "social_handle", label: "Social handle" }] },
        { name: "value", label: "Name, domain or handle checked", required: true, maxLength: 200 },
        { name: "result", label: "What you found", type: "textarea", required: true }, ...optionalSource,
      ]} /></details>
    </section>
    {data.permissions.canSubmit && <section className={card} aria-labelledby="submit-heading"><h3 id="submit-heading" className="text-xl font-semibold">Submit a dated version</h3><p className="mt-3 text-sm text-muted-foreground">Reviewers decide only the wording and scope submitted. Open assets, rights and decisions stay open.</p><BriefActionForm key={"submit:" + data.brief.editRevision} {...common} action="submit" meta={meta} label="Submit brief for review" fields={[
      { name: "reviewerId", label: "Named reviewer", type: "select", required: true, value: data.options.reviewers[0]?.id ?? "", options: data.options.reviewers.map((person) => ({ value: person.id, label: person.name + " (" + person.role + ")" })) },
      { name: "scope", label: "What acceptance covers", type: "textarea", required: true, value: "Audience, opening range and visual direction. Outstanding assets, rights and decisions still need separate resolution." },
      { name: "changeSummary", label: "Summary of this submission", type: "textarea", required: true },
    ]} /></section>}
  </section>;
}
export function BriefWork({ data, workspaceId }: { data: BriefData; workspaceId: string }) {
  const common = { workspaceId, briefId: data.brief.id };
  const assignees = data.options.assignees.map((person) => ({ value: person.id, label: person.name }));
  return <section className={card + " mt-6"} aria-labelledby="work-heading"><h2 id="work-heading" className="text-xl font-semibold">Outstanding work now</h2>
    <p className="mt-3 text-sm text-muted-foreground">Live work status is separate from the submitted brief. Accepting a version does not resolve these items.</p>
    {data.issues.length ? <ul className="mt-4 divide-y">{data.issues.map((issue) => <li key={issue.id} className="py-5"><p className="text-sm font-medium [overflow-wrap:anywhere]">{issue.rangeItemTitle ?? "Overall brief"}</p><IssueSummary issue={issue} /><p className={"mt-3 text-sm text-muted-foreground " + briefText}>Evidence needed: {issue.expectedEvidence}</p>
      {issue.evidence && <p className={"mt-3 text-sm " + briefText}>{issue.status === "completed" ? "Resolution evidence: " : "Previous resolution evidence: "}{issue.evidence}</p>}{issue.completedAt && <p className="mt-2 text-xs text-muted-foreground">{issue.completedByName} · <BriefTime value={issue.completedAt} /></p>}
      {issue.taskHref && <Link href={issue.taskHref} prefetch={false} className={briefLink}>Open linked My work task</Link>}
      {data.permissions.canManageWork && !issue.taskId && <details className="mt-3"><summary className="cursor-pointer py-2 font-medium text-primary">Update this work item</summary><BriefActionForm key={issue.id + ":" + issue.version} {...common} action="update-issue" meta={{ issueId: issue.id, version: issue.version }} label="Save work item" fields={[
        { name: "assigneeId", label: "Responsible person", type: "select", required: true, value: issue.assignee?.id ?? "", options: [{ value: "", label: "Choose an active owner or Operator" }, ...assignees] },
        { name: "status", label: "Work status", type: "select", value: issue.status, options: Object.entries(TASK_STATUS_LABELS).map(([value, label]) => ({ value, label })) },
        { name: "nextAction", label: "Next action", type: "textarea", value: issue.nextAction },
        { name: "evidence", label: "Resolution evidence (required to complete)", type: "textarea", value: "" },
      ]} /></details>}
      {data.permissions.canManageWork && !issue.taskId && issue.status !== "completed" && data.rangeItems.some((item) => item.id === issue.rangeItemId && item.listing !== null) && <BriefActionForm {...common} action="link-task" meta={{ issueId: issue.id }} label="Create linked My work task" />}
    </li>)}</ul> : <p className="mt-4 text-sm text-muted-foreground">No outstanding items recorded.</p>}
    {data.permissions.canManageWork && <details className="mt-5 border-t pt-4"><summary className="cursor-pointer py-2 font-medium text-primary">Record missing work, a right or a decision</summary><BriefActionForm key={"issue:" + data.issues.length} {...common} action="issue" meta={{ requestKey: randomUUID() }} label="Record work item" fields={[
      { name: "rangeItemId", label: "Affected item", type: "select", value: "", options: [{ value: "", label: "Overall brief" }, ...data.rangeItems.map((item) => ({ value: item.id, label: item.title }))] },
      { name: "kind", label: "Type of work", type: "select", value: "missing_asset", options: Object.entries(ISSUE_KIND_LABELS).map(([value, label]) => ({ value, label })) },
      { name: "title", label: "Missing asset, unresolved right or open decision", required: true, maxLength: 200 },
      { name: "assigneeId", label: "Responsible person", type: "select", required: true, value: "", options: [{ value: "", label: "Choose an active owner or Operator" }, ...assignees] },
      { name: "nextAction", label: "Next action", type: "textarea", required: true },
      { name: "expectedEvidence", label: "Evidence that will resolve it", type: "textarea", required: true },
    ]} /><p className="mt-3 text-sm text-muted-foreground">A range item with a real draft gets a linked My work task. Other items stay on this brief; no listing is created.</p></details>}
  </section>;
}
