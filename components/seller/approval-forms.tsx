"use client";

import { useActionState, useState } from "react";
import { requestListingApproval, decideListingApproval, authoriseRequestApprover, type ApprovalFormState } from "@/app/(seller)/workspaces/[workspaceId]/approvals/actions";
import { Button } from "@/components/ui/button";

const inputClass = "mt-2 min-h-12 w-full rounded-lg border border-input bg-background px-3 py-2 text-base disabled:opacity-60";
export type ApproverChoice = { id: string; name: string; role: string };

function Feedback({ state }: { state: ApprovalFormState }) {
  return <>{state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}</>;
}

export function RequestApprovalForm({ workspaceId, listingId, titleVersion, approvers, ownerId, isOwner }: {
  workspaceId: string; listingId: string; titleVersion: number; approvers: ApproverChoice[]; ownerId: string; isOwner: boolean;
}) {
  const [state, action, pending] = useActionState(requestListingApproval, {});
  const [approverId, setApproverId] = useState(ownerId);
  const [dueDate, setDueDate] = useState("");
  const [summary, setSummary] = useState("");
  return <form action={action} className="mt-5 space-y-4">
    <input type="hidden" name="workspaceId" value={workspaceId} /><input type="hidden" name="listingId" value={listingId} /><input type="hidden" name="titleVersion" value={titleVersion} />
    <fieldset disabled={pending} className="space-y-4">
      <label className="block text-sm font-medium">Named approver<select name="approverId" value={approverId} onChange={(event) => setApproverId(event.target.value)} className={inputClass}>{approvers.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}</select></label>
      <p className="text-sm text-muted-foreground">{isOwner ? "Selecting a Reviewer explicitly authorises that person to decide this request and this title version only." : "The workspace owner is the merchant approver. Only the owner can authorise a Reviewer for a request."}</p>
      <label className="block text-sm font-medium">Due date<input type="date" name="dueDate" required value={dueDate} onChange={(event) => setDueDate(event.target.value)} className={inputClass} /></label>
      <label className="block text-sm font-medium">Change summary<textarea name="changeSummary" required maxLength={2000} rows={3} value={summary} onChange={(event) => setSummary(event.target.value)} className={inputClass} placeholder="Explain what changed and what needs a decision." /></label>
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Requesting…" : "Request approval"}</Button>
    </fieldset>
    <Feedback state={state} />
  </form>;
}

export function ApprovalDecisionForm({ workspaceId, workspaceName, requestId, titleVersion, proposedTitle, personalisationRevision, supplierRevision, supplierLabel, pricingRevision, requireApprovalReason = false, approvalReasonLabel, approvalLabel = "Approve this version", allowApproval = true }: {
  workspaceId: string; workspaceName?: string; requestId: string; titleVersion: number; proposedTitle: string; personalisationRevision?: number; supplierRevision?: number; supplierLabel?: string; pricingRevision?: number; requireApprovalReason?: boolean; approvalReasonLabel?: string; approvalLabel?: string; allowApproval?: boolean;
}) {
  const [state, action, pending] = useActionState(decideListingApproval, {});
  const [decision, setDecision] = useState(allowApproval ? "approved" : "changes_requested");
  const [reason, setReason] = useState("");
  return <form action={action} className="mt-5 space-y-4">
    <input type="hidden" name="workspaceId" value={workspaceId} /><input type="hidden" name="requestId" value={requestId} /><input type="hidden" name="titleVersion" value={titleVersion} />
    {pricingRevision !== undefined && <input type="hidden" name="pricingRevision" value={pricingRevision} />}
    {supplierRevision !== undefined && <input type="hidden" name="supplierRevision" value={supplierRevision} />}
    {personalisationRevision !== undefined && <input type="hidden" name="personalisationRevision" value={personalisationRevision} />}
    {workspaceName && <p className="text-sm font-semibold">Deciding for {workspaceName}</p>}
    <p className="text-sm [overflow-wrap:anywhere]">Your decision applies to {pricingRevision !== undefined ? `pricing revision ${pricingRevision}` : supplierRevision !== undefined ? `${supplierLabel ?? "supplier review"} revision ${supplierRevision}` : personalisationRevision !== undefined ? `design and policy revision ${personalisationRevision}` : `version ${titleVersion}`}: <strong>{proposedTitle}</strong>.</p>
    <fieldset disabled={pending} className="space-y-4">
      <label className="block text-sm font-medium">Decision<select name="decision" value={decision} onChange={(event) => setDecision(event.target.value)} className={inputClass}><option value="approved" disabled={!allowApproval}>{approvalLabel}</option><option value="changes_requested">Request changes</option></select></label>
      <label className="block text-sm font-medium">{decision === "changes_requested" ? "Reason for requested changes (required)" : requireApprovalReason ? approvalReasonLabel ?? "Reason for authorising this exact pricing exception (required)" : "Approval note (optional)"}<textarea name="reason" required={decision === "changes_requested" || requireApprovalReason} maxLength={4000} value={reason} onChange={(event) => setReason(event.target.value)} rows={4} className={inputClass} /></label>
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Recording…" : decision === "changes_requested" ? "Request changes" : approvalLabel}</Button>
    </fieldset>
    <Feedback state={state} />
  </form>;
}

export function AuthoriseApproverForm({ workspaceId, workspaceName, requestId, approverId: initialApproverId, approvers }: {
  workspaceId: string; workspaceName?: string; requestId: string; approverId: string; approvers: ApproverChoice[];
}) {
  const [state, action, pending] = useActionState(authoriseRequestApprover, {});
  const [approverId, setApproverId] = useState(approvers.some((person) => person.id === initialApproverId) ? initialApproverId : approvers[0]?.id ?? "");
  return <form action={action} className="mt-4 space-y-3">
    <input type="hidden" name="workspaceId" value={workspaceId} /><input type="hidden" name="requestId" value={requestId} />
    {workspaceName && <p className="text-sm font-semibold">Authorising for {workspaceName}</p>}
    <label className="block text-sm font-medium">Named approver<select name="approverId" value={approverId} onChange={(event) => setApproverId(event.target.value)} disabled={pending} className={inputClass}>{approvers.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}</select></label>
    <p className="text-sm text-muted-foreground">A Reviewer receives authority for this request only. Replacing the approver removes the previous person’s decision authority.</p>
    <Button type="submit" variant="outline" disabled={pending || !approverId} aria-busy={pending} className="min-h-11">{pending ? "Saving…" : "Authorise this approver"}</Button>
    <Feedback state={state} />
  </form>;
}
