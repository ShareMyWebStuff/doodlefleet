"use client";
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import { Confirmation, Text, value } from "@/components/order-cancellations/shared";
import { artworkLink } from "@/components/artwork/presentation";
import type { HandoverDetail, HandoverPreview, HandoverReview } from "@/lib/handover/policy";

const base = (wid: string) => `/api/workspaces/${wid}/handovers`;
function Action({ endpoint, label, build, children, done, refreshPage = true }: { endpoint: string; label: string; build: (form: FormData) => Record<string, unknown>; children: ReactNode; done?: (result: unknown) => void; refreshPage?: boolean }) {
  const save = useWorkspaceSave("The handover action could not be saved.");
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    try {
      const input = build(new FormData(event.currentTarget));
      await save.save(endpoint, "POST", { ...input, requestKey: save.requestKey(input) }, "Saved. Review the current handover result below.", done, refreshPage);
    } catch (error) { save.setError(error instanceof Error ? error.message : "Review the selected handover action."); }
  }}><fieldset disabled={save.busy} className="min-w-0 space-y-4">{children}<button type="submit" className={supplierButton}>{save.busy ? "Saving..." : label}</button></fieldset><SupplierFeedback error={save.error} message={save.message} /></form>;
}
function LinkResult({ token }: { token: string | null }) {
  return token ? <div role="status" className="mt-5 space-y-3 rounded border p-4"><p className="font-semibold">Recipient link ready</p><p className="text-sm">This link requires the named recipient&apos;s verified account. Keep it for the handover; issue a replacement from the package if needed.</p><a href={`/handover/${encodeURIComponent(token)}`} className={artworkLink}>Open recipient download page</a><button type="button" className={supplierButton} onClick={() => navigator.clipboard.writeText(`${window.location.origin}/handover/${encodeURIComponent(token)}`)}>Copy recipient link</button></div> : null;
}
export function CreateHandoverForm({ data }: { data: HandoverReview }) {
  const [token, setToken] = useState<string | null>(null), [createdId, setCreatedId] = useState("");
  return <><Action endpoint={base(data.access.id)} label="Generate selected handover package" build={(form) => ({ title: value(form, "title"), recipientId: value(form, "recipientId"), versionIds: form.getAll("versionIds"), caseIds: form.getAll("caseIds"), expiresHours: Number(value(form, "expiresHours")), confirmed: form.get("confirmed") === "on" })} done={(result) => {
    const saved = result as { downloadToken: string | null; handover: { id: string } }; setToken(saved.downloadToken); setCreatedId(saved.handover.id);
  }}>
    <SupplierField label="Handover name"><input name="title" maxLength={160} required className={supplierField} /></SupplierField>
    <SupplierField label="Named verified recipient"><select name="recipientId" required defaultValue={data.access.ownerId} className={supplierField}>{data.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></SupplierField>
    <SupplierField label="Download link expires after (hours)"><input name="expiresHours" type="number" min={1} max={168} defaultValue={48} required className={supplierField} /></SupplierField>
    <fieldset className="min-w-0 space-y-3 rounded border p-4"><legend className="px-1 font-semibold">Agreed artwork versions</legend><p className="text-sm">Select the exact files agreed for handover. Other versions and case attachments are excluded.</p>{data.versions.map((version) => <label key={version.id} className="flex min-h-11 items-start gap-3 rounded border p-3"><input name="versionIds" type="checkbox" value={version.id} className="mt-1 size-5 shrink-0" /><span className="min-w-0 text-sm [overflow-wrap:anywhere]"><strong>{version.title} · version {version.number}</strong><span className="mt-1 block">{version.filename} · {version.byteSize} bytes</span><span className="mt-1 block">SHA-256: {version.sha256}</span><a href={`/api/workspaces/${data.access.id}/artworks/${version.artworkId}/versions/${version.id}/file`} target="_blank" rel="noopener noreferrer" className={artworkLink + " mt-2"}>Inspect this exact version</a></span></label>)}{!data.versions.length && <p className="text-sm">No completed private artwork versions are available.</p>}</fieldset>
    <fieldset className="min-w-0 space-y-3 rounded border p-4"><legend className="px-1 font-semibold">Open case summaries</legend>{data.cases.map((item) => <label key={item.id} className="flex min-h-11 items-start gap-3 rounded border p-3"><input name="caseIds" type="checkbox" value={item.id} className="mt-1 size-5 shrink-0" /><span className="min-w-0 text-sm [overflow-wrap:anywhere]">{item.title} · {item.status} · {item.ownerName ?? "Unassigned"}</span></label>)}{!data.cases.length && <p className="text-sm">No open customer cases.</p>}</fieldset>
    <p className="text-sm">The package includes the catalogue and current outstanding-work summary. Case exports use internal references and safe status summaries. No shop credentials or buyer addresses are included.</p>
    <Confirmation>I reviewed the catalogue, selected versions, recipient, open cases and outstanding work. Generate this package without closing access.</Confirmation>
  </Action><LinkResult token={token} />{createdId && <Link href={`/workspaces/${data.access.id}/handovers/${createdId}`} prefetch={false} className={artworkLink + " mt-4"}>Open saved package and manifest</Link>}</>;
}
export function IssueHandoverLink({ workspaceId, handoverId }: { workspaceId: string; handoverId: string }) {
  const [token, setToken] = useState<string | null>(null), [epoch, setEpoch] = useState(0);
  return <><Action key={epoch} endpoint={`${base(workspaceId)}/${handoverId}/links`} label="Issue replacement download link" build={(form) => ({ expiresHours: Number(value(form, "expiresHours")), confirmed: form.get("confirmed") === "on" })} done={(result) => { const issued = (result as { downloadToken: string | null }).downloadToken; if (issued) setToken(issued); setEpoch((current) => current + 1); }}><SupplierField label="Replacement link expires after (hours)"><input name="expiresHours" type="number" min={1} max={168} defaultValue={48} required className={supplierField} /></SupplierField><Confirmation>Issue a new link for the same named recipient and invalidate the previous link.</Confirmation></Action><LinkResult token={token} /></>;
}
export function HandoverGrantForm({ data }: { data: HandoverReview }) {
  const deadline = useRef<{ key: string; value: string } | null>(null);
  return <Action endpoint={`${base(data.access.id)}/grants`} label="Authorise handover operator" build={(form) => {
    const userId = value(form, "userId"), hours = Number(value(form, "hours")), reason = value(form, "reason"), key = JSON.stringify({ userId, hours, reason });
    if (!Number.isSafeInteger(hours) || hours < 1 || hours > 720) throw new Error("Choose an expiry from 1 to 720 hours.");
    if (!deadline.current || deadline.current.key !== key) deadline.current = { key, value: new Date(Date.now() + hours * 3_600_000).toISOString() };
    return { userId, expiresAt: deadline.current.value, reason, confirmed: form.get("confirmed") === "on" };
  }}><SupplierField label="Named active Operator"><select name="userId" required defaultValue="" className={supplierField}><option value="" disabled>Choose an Operator</option>{data.members.filter((member) => member.role === "operator").map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></SupplierField><SupplierField label="Authority expires after (hours)"><input name="hours" type="number" min={1} max={720} defaultValue={168} required className={supplierField} /></SupplierField><Text name="reason" label="Internal authority reference" /><Confirmation>I authorise this person to prepare private handover packages and explicitly close this workspace&apos;s service access, including its connection credentials.</Confirmation></Action>;
}
export function RevokeHandoverGrant({ workspaceId, grantId }: { workspaceId: string; grantId: string }) {
  return <Action endpoint={`${base(workspaceId)}/grants/${grantId}/revoke`} label="Revoke handover authority" build={(form) => ({ reason: value(form, "reason") })}><Text name="reason" label="Internal revocation reason" /></Action>;
}
export function CloseHandoverForm({ preview }: { preview: HandoverPreview }) {
  const [result, setResult] = useState<HandoverDetail | null>(null);
  return <>{result?.status !== "closed" && <Action endpoint={`${base(preview.access.id)}/${preview.handoverId}/closure`} label={result?.status === "closing" || preview.dispositions ? "Retry remaining closure steps" : "Confirm closure and revoke service access"} refreshPage={false} build={(form) => ({ previewFingerprint: preview.fingerprint, connectionIds: preview.connections.map((connection) => connection.id), memberIds: preview.members.map((member) => member.id), dispositions: preview.items.map((item, index) => ({ kind: item.kind, id: item.id, ownerId: value(form, `owner-${index}`), disposition: value(form, `disposition-${index}`) })), confirmed: form.get("confirmed") === "on" })} done={(saved) => setResult(saved as HandoverDetail)}>
    <p className="text-sm">Every outstanding item needs an owner and a recorded disposition. This records the handover decision; it does not approve or complete an ordinary task or case.</p>
    {preview.dispositions && <p className="text-sm">This closure has already started. The confirmed dispositions below are retained; retrying only runs its outstanding steps.</p>}
    {preview.items.map((item, index) => { const retained = preview.dispositions?.find((entry) => entry.kind === item.kind && entry.id === item.id); return <fieldset key={`${item.kind}:${item.id}`} className="min-w-0 space-y-4 rounded border p-4"><legend className="px-1 font-semibold">{item.title}</legend><p className="text-sm [overflow-wrap:anywhere]">{item.kind} · {item.id} · currently {item.ownerName ?? "Unassigned"} · {item.status}</p><SupplierField label="Responsible person after closure"><select name={`owner-${index}`} required defaultValue={retained?.ownerId ?? preview.access.ownerId} className={supplierField}>{preview.people.filter((person) => !retained || person.id === retained.ownerId).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></SupplierField><SupplierField label="Disposition and next action (internal references only)"><textarea name={`disposition-${index}`} required defaultValue={retained?.disposition ?? ""} readOnly={!!retained} rows={3} maxLength={2000} className={supplierField} /></SupplierField></fieldset>; })}
    <Confirmation>I reviewed every disposition and the revocation list. Expire handover links, discard this workspace&apos;s stored connection credentials and revoke its delegated service access. Other workspaces keep their own access.</Confirmation>
  </Action>}{result && <section role="status" className="mt-5 space-y-4 rounded border p-4"><h3 className="text-xl font-semibold">{result.status === "closed" ? "Handover closed" : "Closure needs attention"}</h3><p className="text-sm">{result.status === "closed" ? "Closure is recorded. Delegated access and package links have ended; the next protected request rechecks this state." : "Completed steps are retained. Retry the outstanding steps below."}</p><ul className="space-y-3 text-sm">{result.closure?.steps.map((step) => <li key={step.id} className="rounded border p-3 [overflow-wrap:anywhere]">{step.kind} · {step.subjectId} · {step.status}{step.error && <p className="mt-2">{step.error}</p>}</li>)}</ul></section>}</>;
}
