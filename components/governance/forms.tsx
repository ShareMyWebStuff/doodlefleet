"use client";
import { useRef, type ReactNode } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import { Confirmation, Text, value } from "@/components/order-cancellations/shared";

const base = (wid: string) => `/api/workspaces/${wid}/activity`;
function Action({ endpoint, label, build, children }: { endpoint: string; label: string; build: (form: FormData) => Record<string, unknown>; children: ReactNode }) {
  const save = useWorkspaceSave("The activity or retention change could not be saved.");
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    try {
      const input = build(new FormData(event.currentTarget));
      await save.save(endpoint, "POST", { ...input, requestKey: save.requestKey(input) }, "Saved. The current result is shown below.");
    } catch (error) { save.setError(error instanceof Error ? error.message : "Check the selected action."); }
  }}><fieldset disabled={save.busy} className="min-w-0 space-y-4">{children}<button type="submit" className={supplierButton}>{save.busy ? "Saving..." : label}</button></fieldset><SupplierFeedback error={save.error} message={save.message} /></form>;
}

export function RetentionPolicyForm({ workspaceId, dataClass, days }: { workspaceId: string; dataClass: string; days: number }) {
  return <Action endpoint={`${base(workspaceId)}/policy`} label="Save retention period" build={(form) => ({ dataClass, days: Number(value(form, "days")) })}>
    <SupplierField label="Retain for at least (days)"><input name="days" type="number" min={1} max={36500} required defaultValue={days} className={supplierField} /></SupplierField>
    <p className="text-sm">Saving this policy deletes nothing. A preview and a separate confirmation are required.</p>
  </Action>;
}
export function RetentionPreviewForm({ workspaceId, dataClass }: { workspaceId: string; dataClass: string }) {
  return <Action endpoint={`${base(workspaceId)}/retention/preview`} label="Preview retention" build={() => ({ dataClass })}>
    <p className="text-sm">Record a preview of candidates and protected items using the current policy. No data or file is deleted.</p>
  </Action>;
}
export function RetentionHoldForm({ workspaceId, dataClass, subjects }: { workspaceId: string; dataClass: string; subjects: string[] }) {
  return <Action endpoint={`${base(workspaceId)}/retention/holds`} label="Place documented hold" build={(form) => ({ dataClass, subjectId: value(form, "subjectId"), reason: value(form, "reason") })}>
    <SupplierField label="Record to protect"><select name="subjectId" required defaultValue="" className={supplierField}><option value="" disabled>Choose a record</option>{subjects.map((id) => <option key={id} value={id}>{id}</option>)}</select></SupplierField>
    <Text name="reason" label="Hold reason (use internal references, without buyer details or credentials)" />
    <p className="text-sm">The hold is checked again at deletion time, including for an already-open preview.</p>
  </Action>;
}
export function ReleaseRetentionHold({ workspaceId, holdId }: { workspaceId: string; holdId: string }) {
  return <Action endpoint={`${base(workspaceId)}/retention/holds/${holdId}/release`} label="Release this hold" build={(form) => ({ reason: value(form, "reason") })}><Text name="reason" label="Why this hold can be released" /></Action>;
}
export function RetentionDeleteForm({ workspaceId, previewId, retry = false }: { workspaceId: string; previewId: string; retry?: boolean }) {
  return <Action endpoint={`${base(workspaceId)}/retention/deletions`} label={retry ? "Retry failed deletions" : "Confirm eligible data deletion"} build={(form) => ({ previewId, confirmed: form.get("confirmed") === "on" })}>
    <Confirmation>I reviewed this preview. Delete or redact only data and files still eligible now; retain held and protected items and record every result. Keep minimal marketing suppression records.</Confirmation>
    <p className="text-sm">Completed deletions are not repeated. Failed items remain visible for retry.</p>
  </Action>;
}
export function ActivityGrantForm({ workspaceId, people }: { workspaceId: string; people: { id: string; name: string }[] }) {
  const expiry = useRef<{ key: string; value: string } | null>(null);
  return <Action endpoint={`${base(workspaceId)}/grants`} label="Grant activity history access" build={(form) => {
    const userId = value(form, "userId"), hours = Number(value(form, "hours")), reason = value(form, "reason"), key = JSON.stringify({ userId, hours, reason });
    if (!Number.isSafeInteger(hours) || hours < 1 || hours > 720) throw new Error("Choose an expiry from 1 to 720 hours.");
    if (!expiry.current || expiry.current.key !== key) expiry.current = { key, value: new Date(Date.now() + hours * 3_600_000).toISOString() };
    return { userId, expiresAt: expiry.current.value, reason, confirmed: form.get("confirmed") === "on" };
  }}><SupplierField label="Named active Operator"><select name="userId" required defaultValue="" className={supplierField}><option value="" disabled>Choose a person</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></SupplierField><SupplierField label="Access expires after (hours)"><input name="hours" type="number" min={1} max={720} required defaultValue={168} className={supplierField} /></SupplierField><Text name="reason" label="Responsibility and internal authority reference" /><Confirmation>I authorise this person to read this workspace&apos;s safe activity history. Retention changes and deletion remain owner actions.</Confirmation></Action>;
}
export function RevokeActivityGrant({ workspaceId, grantId }: { workspaceId: string; grantId: string }) {
  return <Action endpoint={`${base(workspaceId)}/grants/${grantId}/revoke`} label="Revoke history access" build={(form) => ({ reason: value(form, "reason") })}><Text name="reason" label="Internal reason for revocation" /></Action>;
}
