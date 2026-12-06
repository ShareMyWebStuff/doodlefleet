"use client";

import Link from "next/link";
import { useState } from "react";
import { InvoiceRecordForm, invoiceField, invoiceLink, invoiceText } from "@/components/service-invoices/shared";

const base = (engagementId: string) => `/api/service-invoices/${engagementId}`;
const text = invoiceText;
function amount(value: string, divisor = 100) {
  const digits = Math.log10(divisor);
  if (!Number.isInteger(digits) || digits < 0 || digits > 4) throw new Error("This invoice currency needs a supported minor-unit precision.");
  const pattern = digits === 0 ? /^\d+$/u : new RegExp(`^\\d+(?:\\.\\d{1,${digits}})?$`, "u");
  if (!pattern.test(value)) throw new Error(`Enter a non-negative amount with at most ${digits} decimal places.`);
  const [whole, fraction = ""] = value.split(".");
  const result = Number(whole) * divisor + Number(fraction.padEnd(digits, "0"));
  if (!Number.isSafeInteger(result)) throw new Error("The invoice amount is too large.");
  return result;
}
function Label({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block min-w-0 text-sm font-medium">{label}{children}</label>; }
function DateField({ name, label }: { name: string; label: string }) { return <Label label={label}><input name={name} type="date" required className={invoiceField} /></Label>; }

export function CreateInvoiceForm({ engagementId, currency }: { engagementId: string; currency: string }) {
  const [created, setCreated] = useState<string | null>(null);
  return <div className="space-y-4"><InvoiceRecordForm endpoint={base(engagementId)} button="Prepare invoice draft" success="Invoice draft saved. Open it to select the delivered work and review allowances." build={(form) => ({ source: text(form, "source"), reference: text(form, "reference"), issueDate: text(form, "issueDate"), periodStart: text(form, "periodStart"), periodEnd: text(form, "periodEnd"), currency: text(form, "currency") })} done={(result) => { const data = result as { invoice: { id: string } }; setCreated(data.invoice.id); }}>
    <Label label="Invoice source"><select name="source" className={invoiceField}><option value="peppypress">Create in DoodleFleet</option><option value="external">Record an invoice issued externally</option></select></Label>
    <Label label="Invoice reference"><input name="reference" required maxLength={160} className={invoiceField} /><span className="mt-1 block text-xs font-normal text-muted-foreground">Use the original reference for an external invoice. Retrying that reference recovers the existing invoice.</span></Label>
    <div className="grid gap-4 sm:grid-cols-3"><DateField name="issueDate" label="Issue date" /><DateField name="periodStart" label="Service period starts" /><DateField name="periodEnd" label="Service period ends" /></div>
    <Label label="Invoice currency"><input name="currency" defaultValue={currency} required minLength={3} maxLength={3} className={invoiceField} /></Label>
    <p className="text-sm text-muted-foreground">A draft can be prepared while an extra charge is awaiting merchant approval. Recording an external invoice still requires the exact charge authorisation before final issue.</p>
  </InvoiceRecordForm>{created && <Link href={`/work/service-invoices/${engagementId}/${created}`} prefetch={false} className={invoiceLink}>Open the saved invoice</Link>}</div>;
}

export function RecordWorkForm({ engagementId }: { engagementId: string }) {
  return <InvoiceRecordForm endpoint={`${base(engagementId)}/work`} button="Record completed service work" success="Completed work recorded. It is available to select on an invoice." build={(form) => ({ kind: text(form, "kind"), title: text(form, "title"), reference: text(form, "reference"), completedDate: text(form, "completedDate"), quantity: Number(text(form, "quantity")), ...(text(form, "listingId") ? { listingId: text(form, "listingId") } : {}), ...(text(form, "taskId") ? { taskId: text(form, "taskId") } : {}) })}>
    <Label label="Work type"><select name="kind" className={invoiceField}><option value="revision">Completed listing revision</option><option value="service">Completed package or service work</option><option value="extra">Other extra work</option></select></Label>
    <Label label="Work delivered"><input name="title" required maxLength={200} className={invoiceField} /></Label>
    <Label label="Stable work or delivery reference"><input name="reference" required maxLength={160} className={invoiceField} /></Label>
    <div className="grid gap-4 sm:grid-cols-2"><DateField name="completedDate" label="Date work was delivered" /><Label label="Completed quantity"><input name="quantity" type="number" min={1} step={1} defaultValue={1} required className={invoiceField} /></Label></div>
    <Label label="Related listing ID (required for per-listing revisions)"><input name="listingId" maxLength={200} className={invoiceField} /><span className="mt-1 block text-xs font-normal text-muted-foreground">Use the exact merchant listing reference supplied for this engagement. The allowance belongs to that listing.</span></Label>
    <Label label="Completed task ID (optional)"><input name="taskId" maxLength={200} className={invoiceField} /><span className="mt-1 block text-xs font-normal text-muted-foreground">A linked task must already be completed and belong to this merchant workspace.</span></Label>
  </InvoiceRecordForm>;
}

type WorkOption = { id: string; title: string; reference: string; completedDate: Date | string; quantity: number };
type LineInput = { workId: string; kind: string; quantity: number; unitRateMinor: number };
type DraftLine = { key: number; workId: string; kind: string; quantity: string; rate: string };
const kinds: Record<string, string> = { setup_fee: "Setup fee", recurring_fee: "Recurring service fee", revision: "Listing revision (apply allowance)", included_work: "Included work", extra: "Chargeable extra" };
export function InvoiceLinesForm({ engagementId, invoiceId, revision, lines, work, currency, divisor }: { engagementId: string; invoiceId: string; revision: number; lines: LineInput[]; work: WorkOption[]; currency: string; divisor: number }) {
  const digits = Math.log10(divisor);
  const [items, setItems] = useState<DraftLine[]>(() => lines.map((line, index) => ({ key: index, workId: line.workId, kind: line.kind, quantity: String(line.quantity), rate: (line.unitRateMinor / divisor).toFixed(digits) })));
  const [nextKey, setNextKey] = useState(lines.length);
  function update(key: number, field: keyof Omit<DraftLine, "key">, value: string) { setItems((before) => before.map((line) => line.key === key ? { ...line, [field]: value } : line)); }
  return <InvoiceRecordForm endpoint={`${base(engagementId)}/${invoiceId}`} method="PATCH" button="Save invoice lines and check allowances" success="Draft lines saved. The current allowance calculation and charge authorisations are shown below." build={() => ({ expectedRevision: revision, lines: items.map((line, index) => { if (!line.workId) throw new Error(`Choose the delivered work for line ${index + 1}.`); return { workId: line.workId, kind: line.kind, quantity: Number(line.quantity), unitRateMinor: amount(line.rate, divisor) }; }) })}>
    <p className="text-sm text-muted-foreground">Select the actual completed work for each line. Revision quantities consume the agreed allowance only when an invoice is issued. Save to see the authoritative included and excess amounts.</p>
    {!work.length && <p role="status" className="rounded-lg border p-3 text-sm">Record the completed work first, then select it here.</p>}
    <ol className="space-y-4">{items.map((line, index) => <li key={line.key} className="min-w-0 rounded-lg border p-4"><fieldset className="min-w-0 space-y-4"><legend className="px-1 font-semibold">Invoice line {index + 1}</legend><Label label={`Delivered work for line ${index + 1}`}><select required value={line.workId} onChange={(event) => { const selected = work.find((entry) => entry.id === event.target.value); update(line.key, "workId", event.target.value); if (selected) update(line.key, "quantity", String(selected.quantity)); }} className={invoiceField}><option value="">Choose completed work</option>{work.map((entry) => <option key={entry.id} value={entry.id}>{entry.title} - {entry.reference} - quantity {entry.quantity} - {new Date(entry.completedDate).toISOString().slice(0, 10)}</option>)}</select></Label><Label label={`Charge type for line ${index + 1}`}><select value={line.kind} onChange={(event) => update(line.key, "kind", event.target.value)} className={invoiceField}>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Label><div className="grid gap-4 sm:grid-cols-2"><Label label={`Quantity for line ${index + 1}`}><input type="number" min={1} step={1} required value={line.quantity} onChange={(event) => update(line.key, "quantity", event.target.value)} className={invoiceField} /></Label><Label label={`Proposed/agreed unit rate in ${currency} for line ${index + 1}`}><input inputMode="decimal" required value={line.rate} onChange={(event) => update(line.key, "rate", event.target.value)} className={invoiceField} /></Label></div><button type="button" className={invoiceLink} onClick={() => setItems((before) => before.filter((item) => item.key !== line.key))}>Remove invoice line {index + 1}</button></fieldset></li>)}</ol>
    <button type="button" className={invoiceLink} onClick={() => { setItems((before) => [...before, { key: nextKey, workId: "", kind: "revision", quantity: "1", rate: "" }]); setNextKey((before) => before + 1); }}>Add invoice line</button>
    <p className="text-sm text-muted-foreground">Changing a quantity, rate or work reference needs fresh authorisation for any resulting excess. Saving these entries sends no charge or marketplace request.</p>
  </InvoiceRecordForm>;
}

export function RequestChargeApproval({ engagementId, invoiceId, fingerprint }: { engagementId: string; invoiceId: string; fingerprint: string }) {
  return <InvoiceRecordForm endpoint={`${base(engagementId)}/${invoiceId}/request-approval`} button="Request approval of these exact extras" success="The named merchant can now review the exact charge proposal." build={(form) => ({ fingerprint, note: text(form, "note") })}><Label label="Reason and evidence for the additional charge"><textarea name="note" required maxLength={2000} rows={3} className={invoiceField} /></Label></InvoiceRecordForm>;
}
export function DecideChargeApproval({ engagementId, invoiceId, approvalId, fingerprint }: { engagementId: string; invoiceId: string; approvalId: string; fingerprint: string }) {
  return <InvoiceRecordForm endpoint={`${base(engagementId)}/${invoiceId}/decision`} button="Record my decision on these charges" success="Your decision on this exact charge proposal has been retained." build={(form) => ({ approvalId, fingerprint, decision: text(form, "decision"), evidence: text(form, "evidence") })}><Label label="Decision on the exact displayed excess charge"><select name="decision" className={invoiceField}><option value="approved">Authorise these charges</option><option value="changes_requested">Request changes</option></select></Label><Label label="Decision evidence or correction reason"><textarea name="evidence" required maxLength={2000} rows={3} className={invoiceField} /></Label><p className="text-sm text-muted-foreground">This authorises only the reviewed work, quantity and rate. It does not issue an invoice or move money.</p></InvoiceRecordForm>;
}
export function IssueInvoiceForm({ engagementId, invoiceId, fingerprint, external }: { engagementId: string; invoiceId: string; fingerprint: string; external: boolean }) {
  return <InvoiceRecordForm endpoint={`${base(engagementId)}/${invoiceId}/issue`} button={external ? "Confirm this externally issued invoice" : "Issue this exact invoice"} success="Invoice issued. Its agreement, rates, quantities and authorisations are retained." build={(form) => ({ fingerprint, confirmed: form.get("confirmed") === "on" })}><label className="flex min-h-12 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" />{external ? "I confirm the external reference and issue details match the authorised work shown." : "I confirm the merchant, service period, delivered work and exact authorised charges shown."}</label><p className="text-sm text-muted-foreground">Issue records the invoice locally. It does not collect a payment or send a buyer message.</p></InvoiceRecordForm>;
}
export function RecordInvoiceMovement({ engagementId, invoiceId, currency, divisor }: { engagementId: string; invoiceId: string; currency: string; divisor: number }) {
  return <InvoiceRecordForm endpoint={`${base(engagementId)}/${invoiceId}/movements`} button="Record payment or credit" success="The payment or credit is recorded against this invoice. No money was moved." build={(form) => ({ kind: text(form, "kind"), reference: text(form, "reference"), occurredDate: text(form, "occurredDate"), amountMinor: amount(text(form, "amount"), divisor), currency, evidence: text(form, "evidence") })}><Label label="Entry type"><select name="kind" className={invoiceField}><option value="payment">Payment already received</option><option value="credit">Credit agreed against this invoice</option></select></Label><Label label={`Amount in ${currency}`}><input name="amount" inputMode="decimal" required className={invoiceField} /></Label><DateField name="occurredDate" label="Date payment or credit occurred" /><Label label="Original payment or credit reference"><input name="reference" required maxLength={160} className={invoiceField} /></Label><Label label="Evidence of the recorded payment or credit"><textarea name="evidence" required maxLength={2000} rows={3} className={invoiceField} /></Label><p className="text-sm text-muted-foreground">Use the same original reference when retrying. This is separate from Etsy payouts, buyer refunds and supplier charges.</p></InvoiceRecordForm>;
}
