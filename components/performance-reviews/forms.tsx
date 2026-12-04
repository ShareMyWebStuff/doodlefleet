"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import type { PerformanceReviewDetail, PerformanceReviewOptions, ReviewAction, ReviewCommentary } from "@/lib/performance-reviews/workflow-policy";

const DraftContext = createContext<{ dirty: boolean; setDirty: (value: boolean) => void }>({ dirty: false, setDirty: () => {} });
export function ReviewDraftSession({ children }: { children: ReactNode }) { const [dirty, setDirty] = useState(false); return <DraftContext.Provider value={{ dirty, setDirty }}>{children}</DraftContext.Provider>; }
function utc(value: string) { return value ? new Date(value + "Z").toISOString() : undefined; }
export function CreateReviewForm({ workspaceId, options, month }: { workspaceId: string; options: PerformanceReviewOptions; month: string }) {
  const transport = useWorkspaceSave("The review could not be opened."), router = useRouter();
  return <form data-testid="create-performance-review" className="mt-5 grid min-w-0 gap-5 sm:grid-cols-2" onSubmit={async (event) => {
    event.preventDefault(); const fields = new FormData(event.currentTarget), cutoff = String(fields.get("cutoff") ?? "");
    const body = { shopId: String(fields.get("shopId")), month: String(fields.get("month")), currency: String(fields.get("currency") ?? "").toUpperCase(), ...(cutoff ? { cutoff: utc(cutoff) } : {}) };
    await transport.save<PerformanceReviewDetail>(`/api/workspaces/${workspaceId}/performance-reviews`, "POST", { ...body, requestKey: transport.requestKey(body) }, "Review opened.", (result) => router.push(`/workspaces/${workspaceId}/performance-reviews/${result.review.id}`), false);
  }}><fieldset disabled={transport.busy || !options.shops.length} className="contents"><legend className="sr-only">Choose the merchant shop and reporting month</legend>
    <SupplierField label="Shop"><select name="shopId" required className={supplierField}>{options.shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></SupplierField>
    <SupplierField label="Reporting month"><input type="month" name="month" required defaultValue={month} className={supplierField} /></SupplierField>
    <SupplierField label="Currency (optional)"><input name="currency" maxLength={3} placeholder="All currencies kept separate" className={supplierField} /></SupplierField>
    <SupplierField label="Source cut-off (UTC, optional)"><input type="datetime-local" step="0.001" name="cutoff" className={supplierField} /><span className="mt-2 block text-xs">Leave blank to use the server time. Reporting dates use {options.timeZone}.</span></SupplierField>
    <button type="submit" aria-busy={transport.busy} className={supplierButton + " sm:col-span-2"}>Open or start monthly review</button>
  </fieldset><div className="sm:col-span-2"><SupplierFeedback busy={transport.busy} error={transport.error} message={transport.message} /></div></form>;
}

type ActionInput = Pick<ReviewAction, "id" | "description" | "ownerId" | "dueDate" | "status">;
const renewalLabels = { not_recorded: "Not recorded", renew: "Renew service", adjust: "Renew with changes", pause: "Pause service", end: "End service" };
export function ReviewEditor({ initial }: { initial: PerformanceReviewDetail }) {
  const { setDirty } = useContext(DraftContext);
  const { review, access, people } = initial, transport = useWorkspaceSave("The review could not be saved.");
  const [commentary, setCommentary] = useState<ReviewCommentary>(initial.commentary), [actions, setActions] = useState<ActionInput[]>(initial.actions.map(({ id, description, ownerId, dueDate, status }) => ({ id, description, ownerId, dueDate, status })));
  const change = (index: number, patch: Partial<ActionInput>) => setActions((rows) => rows.map((row, position) => position === index ? { ...row, ...patch } : row));
  return <section className="mt-7 rounded-xl border p-5 sm:p-6" aria-labelledby="review-decisions"><h2 id="review-decisions" className="text-2xl font-semibold">Review and agreed actions</h2>
    <form data-testid="performance-review-editor" onChange={() => setDirty(true)} className="mt-5 space-y-6" onSubmit={async (event) => {
      event.preventDefault(); const body = { expectedRevision: review.revision, commentary, actions };
      await transport.save<PerformanceReviewDetail>(`/api/workspaces/${access.id}/performance-reviews/${review.id}`, "PATCH", { ...body, requestKey: transport.requestKey(body) }, "Review and actions saved.", () => setDirty(false));
    }}><fieldset disabled={transport.busy || !initial.permissions.canEdit} className="min-w-0 space-y-5"><legend className="sr-only">Record the range, retention and renewal decisions</legend>
      <SupplierField label="Range review"><textarea name="rangeReview" rows={4} maxLength={8000} value={commentary.rangeReview} onChange={(event) => setCommentary({ ...commentary, rangeReview: event.target.value })} className={supplierField} /></SupplierField>
      <SupplierField label="Retention review"><textarea name="retentionReview" rows={4} maxLength={8000} value={commentary.retentionReview} onChange={(event) => setCommentary({ ...commentary, retentionReview: event.target.value })} className={supplierField} /><span className="mt-2 block text-xs">Record the retention decision and any follow-up. Deletion remains a separate action in Activity and retention.</span></SupplierField>
      <SupplierField label="Service renewal decision"><select name="renewalDecision" value={commentary.renewalDecision} onChange={(event) => setCommentary({ ...commentary, renewalDecision: event.target.value as ReviewCommentary["renewalDecision"] })} className={supplierField}>{Object.entries(renewalLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></SupplierField>
      <SupplierField label="Renewal notes"><textarea name="renewalNotes" rows={4} maxLength={8000} value={commentary.renewalNotes} onChange={(event) => setCommentary({ ...commentary, renewalNotes: event.target.value })} className={supplierField} /></SupplierField>
      <h3 className="text-xl font-semibold">Actions</h3><p className="text-sm">Give each action a named owner and due date. Complete an agreed action to retain its history.</p>
      <ol className="space-y-5">{actions.map((action, index) => <li key={action.id} className="min-w-0 space-y-4 rounded-lg border p-4"><h4 className="font-semibold">Action {index + 1}</h4>
        <SupplierField label="Action description"><textarea required name={`action-${index}-description`} rows={3} maxLength={2000} value={action.description} onChange={(event) => change(index, { description: event.target.value })} className={supplierField} /></SupplierField>
        <div className="grid gap-4 sm:grid-cols-3"><SupplierField label="Named owner"><select required name={`action-${index}-owner`} value={action.ownerId} onChange={(event) => change(index, { ownerId: event.target.value })} className={supplierField}><option value="">Choose a person</option>{!people.some((person) => person.id === action.ownerId) && action.ownerId && <option value={action.ownerId}>{initial.actions.find((row) => row.id === action.id)?.ownerName ?? "Former member"} (reassignment needed)</option>}{people.map((person) => <option key={person.id} value={person.id}>{person.name} ({person.role})</option>)}</select></SupplierField>
        <SupplierField label="Due date"><input type="date" required name={`action-${index}-due`} value={action.dueDate} onChange={(event) => change(index, { dueDate: event.target.value })} className={supplierField} /></SupplierField>
        <SupplierField label="Status"><select name={`action-${index}-status`} value={action.status} onChange={(event) => change(index, { status: event.target.value as ActionInput["status"] })} className={supplierField}><option value="open">Open</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select></SupplierField></div>
        {!initial.actions.some((row) => row.id === action.id) && <button type="button" onClick={() => { setDirty(true); setActions((rows) => rows.filter((row) => row.id !== action.id)); }} className={supplierButton}>Remove unsaved action {index + 1}</button>}
      </li>)}</ol>
      <button type="button" onClick={() => { setDirty(true); setActions((rows) => [...rows, { id: crypto.randomUUID(), description: "", ownerId: "", dueDate: "", status: "open" }]); }} className={supplierButton}>Add agreed action</button>
      <button type="submit" aria-busy={transport.busy} className={supplierButton + " block"}>Save review and actions</button>
    </fieldset><SupplierFeedback busy={transport.busy} error={transport.error} message={transport.message} /></form>
    <a href={`/workspaces/${access.id}/performance-reviews/${review.id}`} className={supplierButton + " mt-4 inline-flex items-center"}>Reload saved review</a>
  </section>;
}

export function ReviewSharing({ data }: { data: PerformanceReviewDetail }) {
  const { dirty } = useContext(DraftContext);
  const transport = useWorkspaceSave("The report could not be shared."), refresh = useWorkspaceSave("The figures could not be refreshed."), router = useRouter();
  const [confirmed, setConfirmed] = useState(false), [latest, setLatest] = useState(true);
  return <section className="mt-7 rounded-xl border p-5 sm:p-6"><h2 className="text-2xl font-semibold">Refresh or share this report</h2><p className="mt-3 text-sm">Sharing preserves the saved figures, commentary and actions at this cut-off. Save your review before sharing. A revised report leaves each earlier shared version unchanged.</p>
    {dirty && <p role="status" className="mt-4 text-sm font-semibold">Save your review and actions before refreshing or sharing this report.</p>}
    {data.permissions.canRefresh && <form data-testid="refresh-performance-review" className="mt-5 space-y-4" onSubmit={async (event) => {
      event.preventDefault(); const fields = new FormData(event.currentTarget), cutoff = String(fields.get("cutoff") ?? ""); const body = { expectedRevision: data.review.revision, ...(!latest && cutoff ? { cutoff: utc(cutoff) } : {}) };
      await refresh.save(`/api/workspaces/${data.access.id}/performance-reviews/${data.review.id}/refresh`, "POST", { ...body, requestKey: refresh.requestKey(body) }, "Source figures refreshed. Review the changes before sharing.");
    }}><fieldset disabled={dirty || refresh.busy || transport.busy} className="space-y-4"><legend className="font-semibold">Refresh the saved draft figures</legend><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={latest} onChange={(event) => setLatest(event.target.checked)} className="size-5 accent-primary" />Use the current server time as the new cut-off</label>
      {!latest && <SupplierField label="New source cut-off (UTC)"><input type="datetime-local" step="0.001" required name="cutoff" defaultValue={data.review.cutoff.replace("Z", "")} className={supplierField} /></SupplierField>}
      <button type="submit" className={supplierButton} aria-busy={refresh.busy}>Refresh draft figures</button></fieldset><SupplierFeedback busy={refresh.busy} error={refresh.error} message={refresh.message} /></form>}
    {data.permissions.canShare && <form data-testid="share-performance-review" className="mt-7 space-y-4" onSubmit={async (event) => {
      event.preventDefault(); if (!confirmed) return; const body = { expectedRevision: data.review.revision, fingerprint: data.review.fingerprint, confirmed: true };
      await transport.save<PerformanceReviewDetail>(`/api/workspaces/${data.access.id}/performance-reviews/${data.review.id}/share`, "POST", { ...body, requestKey: transport.requestKey(body) }, "Dated report shared in this workspace.", (result) => { const version = result.versions[0]; if (version) router.push(version.href); });
    }}><fieldset disabled={dirty || transport.busy || refresh.busy} className="space-y-4"><legend className="font-semibold">Share a dated version with the merchant</legend><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="size-5 accent-primary" />I reviewed these saved figures, commentary, period and source cut-off.</label><button type="submit" disabled={!confirmed} aria-busy={transport.busy} className={supplierButton}>Share dated report</button></fieldset><SupplierFeedback busy={transport.busy} error={transport.error} message={transport.message} /></form>}
  </section>;
}
