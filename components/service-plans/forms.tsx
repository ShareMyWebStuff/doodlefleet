"use client";

import { useActionState, useState } from "react";
import { updateServicePlan, type PlanActionState } from "@/app/(seller)/work/service-plan/actions";
import { Button } from "@/components/ui/button";
import { SERVICE_PACKAGES, SERVICE_PACKAGE_LABELS, TERM_FIELDS, type ServicePlanTerms } from "@/lib/service-plans/policy";
import { PLAN_FIELD_GROUPS, PLAN_TERM_LABELS } from "@/components/service-plans/labels";

const fieldClass = "mt-2 block min-h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base";
const moneyFields = new Set(["feeAmount", "spendLimitAmount", "advertisingSpendLimitAmount", "refundLimitAmount"]);
const shortFields = new Set(["currency", "feeAmount", "spendLimitAmount", "advertisingSpendLimitAmount", "refundLimitAmount", "listingAllowance", "revisionAllowance"]);

function ActionFeedback({ state }: { state: PlanActionState }) {
  return <>{state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}</>;
}
function EngagementInput({ engagementId, action }: { engagementId: string; action: string }) {
  return <><input type="hidden" name="engagementId" value={engagementId} /><input type="hidden" name="action" value={action} /></>;
}

export function PlanDraftForm({ engagementId, baseVersion, editRevision, terms, changes, changeRequestId }: {
  engagementId: string; baseVersion: number | null; editRevision: number | null; terms: ServicePlanTerms;
  changes: { id: string; proposedWork: string; status: string }[]; changeRequestId: string | null;
}) {
  const [state, action, pending] = useActionState(updateServicePlan, {});
  const [values, setValues] = useState(() => Object.fromEntries(TERM_FIELDS.map((name) => [name, terms[name] === null ? "" : String(terms[name])])) as Record<keyof ServicePlanTerms, string>);
  const [change, setChange] = useState(changeRequestId ?? "");
  function update(name: keyof ServicePlanTerms, value: string) { setValues((previous) => ({ ...previous, [name]: value })); }
  return <form action={action} className="mt-5 space-y-5">
    <EngagementInput engagementId={engagementId} action="save" /><input type="hidden" name="baseVersion" value={baseVersion ?? ""} /><input type="hidden" name="editRevision" value={editRevision ?? ""} />
    <fieldset disabled={pending} className="min-w-0 space-y-5 disabled:opacity-60">
      <label className="block text-sm font-medium">Related out-of-scope request<select name="changeRequestId" value={change} onChange={(event) => setChange(event.target.value)} className={fieldClass}><option value="">No linked request</option>{changes.filter((item) => item.status === "open").map((item) => <option key={item.id} value={item.id}>{item.proposedWork}</option>)}</select></label>
      {PLAN_FIELD_GROUPS.map((group) => <fieldset key={group.title} className="min-w-0 space-y-4 rounded-lg border p-4"><legend className="px-1 text-base font-semibold">{group.title}</legend>
        {group.fields.map((name) => <label key={name} className="block text-sm font-medium">{PLAN_TERM_LABELS[name]}
          {name === "package" ? <select name={name} value={values[name]} onChange={(event) => update(name, event.target.value)} className={fieldClass}><option value="">Not agreed</option>{SERVICE_PACKAGES.map((value) => <option key={value} value={value}>{SERVICE_PACKAGE_LABELS[value]}</option>)}</select>
            : shortFields.has(name) ? <input name={name} value={values[name]} onChange={(event) => update(name, event.target.value)} type={name === "listingAllowance" || name === "revisionAllowance" ? "number" : "text"} min={name === "listingAllowance" || name === "revisionAllowance" ? 0 : undefined} max={name === "listingAllowance" || name === "revisionAllowance" ? 1_000_000 : undefined} step={name === "listingAllowance" || name === "revisionAllowance" ? 1 : undefined} inputMode={moneyFields.has(name) ? "decimal" : name === "currency" ? "text" : "numeric"} maxLength={name === "currency" ? 3 : 16} placeholder={name === "currency" ? "e.g. GBP" : "Not agreed"} className={fieldClass} />
              : <textarea name={name} value={values[name]} onChange={(event) => update(name, event.target.value)} rows={3} maxLength={name === "escalationContact" ? 500 : 4000} placeholder="Not agreed" className={fieldClass} />}
          {name === "revisionAllowance" && <span className="mt-1 block text-xs font-normal text-muted-foreground">The allowance applies to each included listing.</span>}
          {moneyFields.has(name) && <span className="mt-1 block text-xs font-normal text-muted-foreground">Amount in the chosen currency. Enter 0 for an agreed zero; leave blank while it is not agreed.</span>}
        </label>)}
      </fieldset>)}
      <p className="text-sm text-muted-foreground">You can save incomplete terms. All terms must be complete before submission. These records do not grant publication, spending or refund permissions.</p>
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12">{pending ? "Saving…" : "Save draft terms"}</Button>
    </fieldset><ActionFeedback state={state} />
  </form>;
}

export function PlanSubmitForm({ engagementId, version, editRevision }: { engagementId: string; version: number; editRevision: number }) {
  const [state, action, pending] = useActionState(updateServicePlan, {});
  const [evidence, setEvidence] = useState("");
  return <form action={action} className="mt-4 space-y-4">
    <EngagementInput engagementId={engagementId} action="submit" /><input type="hidden" name="version" value={version} /><input type="hidden" name="editRevision" value={editRevision} />
    <fieldset disabled={pending} className="min-w-0 space-y-4 disabled:opacity-60"><label className="block text-sm font-medium">Representative’s submission evidence<textarea name="evidence" value={evidence} onChange={(event) => setEvidence(event.target.value)} required maxLength={4000} rows={3} className={fieldClass} /><span className="mt-1 block text-xs font-normal text-muted-foreground">Confirm that you offer this exact version on behalf of DoodleFleet.</span></label>
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12 max-w-full whitespace-normal">{pending ? "Submitting…" : "Submit version " + version + " for merchant review"}</Button>
    </fieldset><ActionFeedback state={state} />
  </form>;
}

export function PlanDecisionForm({ engagementId, version }: { engagementId: string; version: number }) {
  const [state, action, pending] = useActionState(updateServicePlan, {});
  const [evidence, setEvidence] = useState("");
  return <form action={action} className="mt-4 space-y-4">
    <EngagementInput engagementId={engagementId} action="decide" /><input type="hidden" name="version" value={version} />
    <fieldset disabled={pending} className="min-w-0 space-y-4 disabled:opacity-60"><label className="block text-sm font-medium">Decision evidence or correction reason<textarea name="evidence" value={evidence} onChange={(event) => setEvidence(event.target.value)} required maxLength={4000} rows={4} className={fieldClass} /><span className="mt-1 block text-xs font-normal text-muted-foreground">Record your agreement to these exact terms, or explain what must change.</span></label>
      <div className="flex flex-wrap gap-3"><Button type="submit" name="decision" value="accepted" disabled={pending} aria-busy={pending} className="min-h-12 max-w-full whitespace-normal">Accept version {version}</Button><Button type="submit" name="decision" value="changes_requested" variant="outline" disabled={pending} className="min-h-12">Request changes</Button></div>
    </fieldset><ActionFeedback state={state} />
  </form>;
}

export function PlanChangeForm({ engagementId, baseVersion, requestKey }: { engagementId: string; baseVersion: number; requestKey: string }) {
  const [state, action, pending] = useActionState(updateServicePlan, {});
  const [values, setValues] = useState({ proposedWork: "", feeEffect: "", allowanceEffect: "", dateEffect: "" });
  const labels = { proposedWork: "Proposed extra work", feeEffect: "Effect on fees", allowanceEffect: "Effect on allowances", dateEffect: "Effect on dates" };
  return <form action={action} className="mt-4 space-y-4">
    <EngagementInput engagementId={engagementId} action="change" /><input type="hidden" name="baseVersion" value={baseVersion} /><input type="hidden" name="requestKey" value={requestKey} />
    <fieldset disabled={pending} className="min-w-0 space-y-4 disabled:opacity-60">{(Object.keys(labels) as (keyof typeof labels)[]).map((name) => <label key={name} className="block text-sm font-medium">{labels[name]}<textarea name={name} value={values[name]} onChange={(event) => setValues((previous) => ({ ...previous, [name]: event.target.value }))} required maxLength={4000} rows={name === "proposedWork" ? 3 : 2} className={fieldClass} /></label>)}
      <p className="text-sm text-muted-foreground">Describe each effect, including “No change” where appropriate. The current agreement stays in force until a revised plan is accepted.</p><Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12">{pending ? "Saving…" : "Raise out-of-scope request"}</Button>
    </fieldset><ActionFeedback state={state} />
  </form>;
}
