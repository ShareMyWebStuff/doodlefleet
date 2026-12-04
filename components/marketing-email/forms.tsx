"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { ApprovalDecisionForm, AuthoriseApproverForm } from "@/components/seller/approval-forms";
import { SupplierField, SupplierFeedback, supplierButton, supplierField } from "@/components/suppliers/shared";
import { EMAIL_PURPOSES, type EmailAudienceDetail, type EmailAudienceRecord, type EmailCampaignDetail, type EmailGrantRecord, type EmailJobRecord } from "@/lib/marketing-email/policy";

const field = supplierField + " scroll-m-6";
const button = supplierButton + " scroll-m-6";
const value = (form: FormData, name: string) => String(form.get(name) ?? "");
const base = (workspaceId: string) => `/api/workspaces/${workspaceId}`;
const DraftContext = createContext({ dirty: false, changed: () => {}, saved: () => {} });
export function EmailDraftSession({ children }: { children: ReactNode }) { const [dirty, setDirty] = useState(false); return <DraftContext.Provider value={{ dirty, changed: () => setDirty(true), saved: () => setDirty(false) }}>{children}</DraftContext.Provider>; }

export function CreateEmailAudience({ workspaceId, merchantName }: { workspaceId: string; merchantName: string }) {
  const save = useWorkspaceSave("The email audience could not be created."); const router = useRouter();
  return <form data-testid="email-audience-create" className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); const body = { name: value(form, "name"), merchantName: value(form, "merchantName"), senderName: value(form, "senderName") };
    await save.save<EmailAudienceDetail>(base(workspaceId) + "/email-audience", "POST", { ...body, requestKey: save.requestKey(body) }, "Audience created with a separate public opt-in page.", (result) => router.push(`/workspaces/${workspaceId}/email-audience/${result.audience.id}`));
  }}><fieldset disabled={save.busy} className="space-y-4"><legend className="sr-only">Create a separate merchant marketing audience</legend>
    <SupplierField label="Audience name"><input name="name" required maxLength={200} className={field} placeholder="Botanical print subscribers" /></SupplierField>
    <SupplierField label="Merchant who will contact subscribers"><input name="merchantName" required maxLength={200} defaultValue={merchantName} className={field} /></SupplierField>
    <SupplierField label="Sender display name"><input name="senderName" required maxLength={200} defaultValue={merchantName} className={field} /></SupplierField>
    <p className="text-sm text-muted-foreground">Subscribers choose collection news and feedback requests separately. Buyer and order imports do not add anyone to this audience.</p>
    <button type="submit" className={button}>Create email audience</button>
  </fieldset><SupplierFeedback {...save} /></form>;
}

export function EmailCampaignEditor({ workspaceId, audiences, detail }: { workspaceId: string; audiences: EmailAudienceRecord[]; detail?: EmailCampaignDetail }) {
  const save = useWorkspaceSave("The email draft could not be saved."); const router = useRouter(); const session = useContext(DraftContext);
  const initial = detail?.revision.content;
  const [audienceId, setAudience] = useState(initial?.audienceId ?? audiences[0]?.id ?? "");
  const audience = audiences.find((item) => item.id === audienceId);
  return <form data-testid="email-campaign-editor" className="mt-5 space-y-4" onChange={session.changed} onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const body = { title: value(form, "title"), audienceId, purpose: value(form, "purpose"), subject: value(form, "subject"), body: value(form, "body"), ...(detail ? { expectedRevision: detail.campaign.currentRevision } : {}) };
    await save.save<EmailCampaignDetail>(base(workspaceId) + "/email-campaigns" + (detail ? "/" + detail.campaign.id : ""), detail ? "PUT" : "POST", { ...body, requestKey: save.requestKey(body) }, "Email draft saved. Review its exact message and consent segment.", (result) => { session.saved(); if (!detail) router.push(result.campaign.href); });
  }}><fieldset disabled={save.busy || audiences.length === 0} className="space-y-4"><legend className="sr-only">Save an email draft without sending it</legend>
    <SupplierField label="Internal campaign name"><input name="title" required maxLength={200} defaultValue={detail?.campaign.title ?? ""} className={field} /></SupplierField>
    <SupplierField label="Selected audience"><select name="audienceId" value={audienceId} onChange={(event) => setAudience(event.target.value)} required className={field}>{audiences.map((item) => <option key={item.id} value={item.id}>{item.merchantName} — {item.name}</option>)}</select></SupplierField>
    <SupplierField label="Permission required for this message"><select name="purpose" defaultValue={initial?.purpose ?? "collection_news"} className={field}>{EMAIL_PURPOSES.map((purpose) => <option key={purpose.value} value={purpose.value}>{purpose.label}</option>)}</select></SupplierField>
    <p className="text-sm [overflow-wrap:anywhere]">Sender: {audience ? `${audience.senderName} <${audience.fromAddress}>` : "Choose an audience"}</p>
    <SupplierField label="Email subject"><input name="subject" maxLength={200} defaultValue={initial?.subject ?? ""} className={field} /></SupplierField>
    <SupplierField label="Email body"><textarea name="body" rows={9} maxLength={10000} defaultValue={initial?.body ?? ""} className={field} /></SupplierField>
    <p className="text-sm text-muted-foreground">A recipient-specific unsubscribe link is added to each message. Saving a draft sends nothing; incomplete work can be saved before review.</p>
    <button type="submit" className={button}>Save email draft</button>
  </fieldset>{session.dirty && <p role="status" className="text-sm">Save your changes to update the reviewed preview. Approval and sending use saved revisions.</p>}<SupplierFeedback {...save} /></form>;
}

export function EmailApprovalRequest({ data }: { data: EmailCampaignDetail }) {
  const save = useWorkspaceSave("The email approval could not be requested."); const session = useContext(DraftContext);
  return <form data-testid="email-request-approval" className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); const body = { revision: data.revision.number, fingerprint: data.revision.fingerprint, approverId: value(form, "approverId"), dueDate: value(form, "dueDate"), changeSummary: value(form, "changeSummary") };
    await save.save(base(data.access.id) + "/email-campaigns/" + data.campaign.id + "/request-approval", "POST", { ...body, requestKey: save.requestKey(body) }, "Approval requested for the exact saved email and audience permission.");
  }}><fieldset disabled={save.busy || session.dirty || data.preview.blockers.length > 0} className="space-y-4"><legend className="sr-only">Request review of this exact email revision</legend>
    <SupplierField label="Named email approver"><select name="approverId" required className={field}>{data.reviewers.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}</select></SupplierField>
    <SupplierField label="Decision due date"><input name="dueDate" type="date" required className={field} /></SupplierField>
    <SupplierField label="Change summary for the reviewer"><textarea name="changeSummary" rows={3} required maxLength={2000} className={field} /></SupplierField>
    <button type="submit" className={button}>Request email approval</button>
  </fieldset>{session.dirty && <p role="status" className="text-sm">Save the email changes before requesting review.</p>}<SupplierFeedback {...save} /></form>;
}

export function EmailReviewDecision({ data }: { data: EmailCampaignDetail }) {
  const session = useContext(DraftContext); const request = data.revision.approval;
  if (!request) return null;
  return <div className="mt-4 space-y-5">{request.canDecide && (session.dirty ? <p role="status">Save the email changes before deciding a revision.</p> : <ApprovalDecisionForm workspaceId={data.access.id} workspaceName={data.access.name} requestId={request.id} titleVersion={request.titleVersion} proposedTitle={request.submittedTitle} />)}{request.canAuthorize && <AuthoriseApproverForm workspaceId={data.access.id} workspaceName={data.access.name} requestId={request.id} approverId={request.approver.id} approvers={data.reviewers} />}</div>;
}

export function QueueMarketingEmail({ data }: { data: EmailCampaignDetail }) {
  const save = useWorkspaceSave("The approved email could not be queued."); const session = useContext(DraftContext); const [confirmed, setConfirmed] = useState(false);
  return <form data-testid="email-queue" className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); const body = { revision: data.revision.number, fingerprint: data.revision.fingerprint, providerKey: value(form, "providerKey") };
    await save.save(base(data.access.id) + "/email-campaigns/" + data.campaign.id + "/queue", "POST", { ...body, requestKey: save.requestKey(body) }, "Approved email queued. Each recipient's current consent is checked again before delivery.");
  }}><fieldset disabled={save.busy || session.dirty || !data.permissions.canQueue || data.providers.length === 0} className="space-y-4"><legend className="sr-only">Queue only this approved email revision and permission segment</legend>
    <SupplierField label="Email delivery route"><select name="providerKey" required className={field}>{data.providers.map((provider) => <option key={provider.key} value={provider.key}>{provider.label}{provider.origin === "fixture" ? " (fixture)" : ""}</option>)}</select></SupplierField>
    <label className="flex min-h-11 items-start gap-3 text-sm"><input name="confirmed" type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 size-5 shrink-0 accent-primary" /><span>Queue saved revision {data.revision.number} for the reviewed audience and permission. Current withdrawals and suppressions still take precedence.</span></label>
    <button type="submit" disabled={!confirmed} className={button}>Queue approved email</button>
  </fieldset>{session.dirty && <p role="status" className="text-sm">Save and review the changed email before sending.</p>}{data.providers.length === 0 && <p className="text-sm">Email delivery needs to be configured before this campaign can be queued.</p>}<SupplierFeedback {...save} /></form>;
}

export function RetryMarketingEmail({ data, job }: { data: EmailCampaignDetail; job: EmailJobRecord }) {
  const save = useWorkspaceSave("The email job could not be resumed.");
  return <div className="mt-4"><button type="button" disabled={save.busy} className={button} onClick={async () => { const body = { jobId: job.id }; await save.save(base(data.access.id) + "/email-campaigns/" + data.campaign.id + "/retry", "POST", { ...body, requestKey: save.requestKey(body) }, "Eligible unfinished deliveries queued for a fresh consent check."); }}>Retry eligible deliveries</button><SupplierFeedback {...save} /></div>;
}

export function GrantMarketingEmail({ data }: { data: EmailAudienceDetail }) {
  const save = useWorkspaceSave("Email sending access could not be granted.");
  return <form data-testid="email-grant" className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    try { const body = { userId: value(form, "userId"), purpose: value(form, "purpose"), expiresAt: new Date(value(form, "expiresAt") + "Z").toISOString() }; await save.save(base(data.access.id) + "/email-audience/" + data.audience.id + "/grants", "POST", { ...body, requestKey: save.requestKey(body) }, "Sending access granted for this audience and permission only."); }
    catch { save.setError("Choose a valid access expiry time."); }
  }}><fieldset disabled={save.busy || data.people.length === 0} className="space-y-4"><legend className="sr-only">Give a named Operator scoped marketing-send authority</legend>
    <SupplierField label="Named Operator"><select name="userId" required className={field}>{data.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></SupplierField>
    <SupplierField label="Permission segment"><select name="purpose" className={field}>{EMAIL_PURPOSES.map((purpose) => <option key={purpose.value} value={purpose.value}>{purpose.label}</option>)}</select></SupplierField>
    <SupplierField label="Sending access expires at (UTC)"><input name="expiresAt" type="datetime-local" step="0.001" required className={field} /></SupplierField>
    <button type="submit" className={button}>Grant scoped email sending</button>
  </fieldset>{data.people.length === 0 && <p className="text-sm">Invite an Operator through People and permissions first.</p>}<SupplierFeedback {...save} /></form>;
}

export function RevokeMarketingEmail({ workspaceId, grant }: { workspaceId: string; grant: EmailGrantRecord }) {
  const save = useWorkspaceSave("Email sending access could not be revoked.");
  return <div className="mt-3"><button type="button" disabled={save.busy || Boolean(grant.revokedAt)} className={button} onClick={async () => { const body = { grantId: grant.id }; await save.save(base(workspaceId) + "/email-audience/" + grant.audienceId + "/grants/revoke", "POST", { ...body, requestKey: save.requestKey(body) }, "Email sending access revoked. Queued jobs recheck it before sending."); }}>Revoke sending access</button><SupplierFeedback {...save} /></div>;
}
