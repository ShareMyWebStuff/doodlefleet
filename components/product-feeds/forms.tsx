"use client";

import { useState } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierField, SupplierFeedback, supplierButton, supplierField } from "@/components/suppliers/shared";
import type { FeedDeliveryRecord, FeedPreviewItem, FeedUrlCheck, ProductFeedDetail } from "@/lib/product-feeds/policy";

const field = supplierField + " scroll-m-6";
const button = supplierButton + " scroll-m-6";
const value = (form: FormData, name: string) => String(form.get(name) ?? "");
const instant = (at: string) => new Date(at + "Z").toISOString();
const utcValue = (at: string) => new Date(at).toISOString().slice(0, 23);
const root = (data: ProductFeedDetail) => `/api/workspaces/${data.access.id}/shops/${data.shop.id}/product-feeds/${data.destination}`;

export function FeedConfigurationForm({ data }: { data: ProductFeedDetail }) {
  const save = useWorkspaceSave("The feed destination could not be saved.");
  const config = data.configuration;
  return <form data-testid="feed-configuration" className="mt-5 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(["accountId", "dataSourceId", "domain", "market", "language"].map((name) => [name, value(form, name)]));
    await save.save(root(data) + "/configure", "POST", { ...body, requestKey: save.requestKey(body) }, "Feed destination saved. Review its account, domain and checkout evidence.");
  }}><fieldset disabled={save.busy} className="grid gap-4 sm:grid-cols-2"><legend className="sr-only">Configure this shop and Google Merchant Center destination</legend>
    <SupplierField label="Merchant Center account ID"><input name="accountId" required maxLength={200} defaultValue={config?.accountId ?? ""} className={field} /></SupplierField>
    <SupplierField label="Owning product data source ID"><input name="dataSourceId" required maxLength={200} defaultValue={config?.dataSourceId ?? ""} className={field} /></SupplierField>
    <SupplierField label="Merchant website origin"><input name="domain" type="url" required maxLength={2000} placeholder="https://www.example.com" defaultValue={config?.domain ?? ""} className={field} /></SupplierField>
    <SupplierField label="Sales market (country code)"><input name="market" required minLength={2} maxLength={2} defaultValue={config?.market ?? "GB"} className={field} /></SupplierField>
    <SupplierField label="Feed language"><input name="language" required maxLength={10} defaultValue={config?.language ?? "en"} className={field} /></SupplierField>
    <div className="flex items-end"><button className={button} type="submit">Save feed destination</button></div>
  </fieldset><SupplierFeedback {...save} /></form>;
}

const checkLabels = { account: "Account access", domain: "Verified and claimed domain", checkout: "Direct checkout on this website" } as const;
export function FeedEligibilityForm({ data, kind, now }: { data: ProductFeedDetail; kind: keyof typeof checkLabels; now: string }) {
  const save = useWorkspaceSave("The eligibility evidence could not be recorded.");
  const previous = data.checks.find((check) => check.kind === kind);
  const [status, setStatus] = useState(previous?.status ?? "not_checked");
  return <form data-testid={"feed-check-" + kind} className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    try {
      const body = { kind, status, reference: value(form, "reference"), checkedAt: instant(value(form, "checkedAt")), url: value(form, "url"), finalUrl: value(form, "finalUrl"), notes: value(form, "notes") };
      await save.save(root(data) + "/checks", "POST", { ...body, requestKey: save.requestKey(body) }, "Eligibility evidence recorded for this destination.");
    } catch { save.setError("Choose a valid evidence check date and time."); }
  }}><fieldset disabled={save.busy} className="space-y-4"><legend className="sr-only">{checkLabels[kind]}</legend>
    <SupplierField label="Recorded result"><select name="status" value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className={field}><option value="not_checked">Not checked</option><option value="pass">Requirement met</option><option value="fail">Requirement not met</option></select></SupplierField>
    <SupplierField label="Evidence reference"><input name="reference" required={status !== "not_checked"} maxLength={1000} defaultValue={previous?.reference ?? ""} className={field} /></SupplierField>
    <SupplierField label="Checked at (UTC)"><input name="checkedAt" type="datetime-local" step="0.001" required defaultValue={utcValue(now)} className={field} /></SupplierField>
    <SupplierField label="Website or account page checked"><input name="url" type="url" maxLength={2000} defaultValue={previous?.url || (kind === "account" ? "https://merchants.google.com/" : data.configuration?.domain ?? "")} className={field} /></SupplierField>
    <SupplierField label="Final website URL after redirects"><input name="finalUrl" type="url" maxLength={2000} defaultValue={previous?.finalUrl || (kind === "account" ? "https://merchants.google.com/" : data.configuration?.domain ?? "")} className={field} /></SupplierField>
    <SupplierField label="What was checked or needs correcting"><textarea name="notes" rows={3} maxLength={2000} defaultValue={previous?.notes ?? ""} className={field} /></SupplierField>
    <button type="submit" className={button}>Record {checkLabels[kind].toLowerCase()}</button>
  </fieldset><SupplierFeedback {...save} /></form>;
}

function UrlCheckFields({ prefix, label, existing, now }: { prefix: string; label: string; existing: FeedUrlCheck | null | undefined; now: string }) {
  return <fieldset className="space-y-3 rounded-lg border p-4"><legend className="px-1 font-medium">{label}</legend>
    <SupplierField label="URL check result"><select name={prefix + "Status"} defaultValue={existing?.status ?? "not_checked"} className={field}><option value="not_checked">Not checked</option><option value="pass">Working and matches the approved item</option><option value="fail">Broken or does not match</option></select></SupplierField>
    <SupplierField label="URL evidence reference"><input name={prefix + "Reference"} maxLength={1000} defaultValue={existing?.reference ?? ""} className={field} /></SupplierField>
    <SupplierField label="URL checked at (UTC)"><input name={prefix + "CheckedAt"} type="datetime-local" step="0.001" required defaultValue={utcValue(existing?.checkedAt || now)} className={field} /></SupplierField>
    <SupplierField label="Final public URL after redirects"><input name={prefix + "FinalUrl"} type="url" maxLength={2000} defaultValue={existing?.finalUrl ?? ""} className={field} /></SupplierField>
  </fieldset>;
}

export function FeedItemReferenceForm({ data, item, now }: { data: ProductFeedDetail; item: FeedPreviewItem; now: string }) {
  const save = useWorkspaceSave("The approved item's public references could not be saved.");
  const binding = item.binding;
  const readCheck = (form: FormData, prefix: string) => ({ status: value(form, prefix + "Status"), reference: value(form, prefix + "Reference"), checkedAt: instant(value(form, prefix + "CheckedAt")), finalUrl: value(form, prefix + "FinalUrl") });
  return <form data-testid="feed-item-reference" className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    try {
      const identifiers = value(form, "identifierExists");
      const body = { listingId: item.listingId, variantId: item.variantId, approvalId: item.approvalId, approvalFingerprint: item.approvalFingerprint, heroChecksum: item.heroChecksum, productUrl: value(form, "productUrl"), imageUrl: value(form, "imageUrl"), brand: value(form, "brand"), gtin: value(form, "gtin"), mpn: value(form, "mpn"), identifierExists: identifiers === "unknown" ? null : identifiers === "yes", productCheck: readCheck(form, "product"), imageCheck: readCheck(form, "image") };
      await save.save(root(data) + "/items", "POST", { ...body, requestKey: save.requestKey(body) }, "Public references saved against the exact approved listing and image.");
    } catch { save.setError("Choose valid dates for the public URL checks."); }
  }}><fieldset disabled={save.busy} className="space-y-4"><legend className="sr-only">Public feed references for {item.sku}</legend>
    <p className="text-sm">These references use the approved title, price and image shown in the preview. Leave an unknown value blank to save incomplete work.</p>
    <SupplierField label="Public product URL on the merchant website"><input name="productUrl" type="url" maxLength={2000} defaultValue={binding?.productUrl ?? ""} className={field} /></SupplierField>
    <SupplierField label="Public URL for this exact approved image"><input name="imageUrl" type="url" maxLength={2000} defaultValue={binding?.imageUrl ?? ""} className={field} /></SupplierField>
    <SupplierField label="Brand (when applicable)"><input name="brand" maxLength={200} defaultValue={binding?.brand ?? ""} className={field} /></SupplierField>
    <SupplierField label="Manufacturer identifiers"><select name="identifierExists" defaultValue={binding?.identifierExists === null || binding?.identifierExists === undefined ? "unknown" : binding.identifierExists ? "yes" : "no"} className={field}><option value="unknown">Not checked</option><option value="yes">Identifiers exist</option><option value="no">No manufacturer-assigned identifiers exist</option></select></SupplierField>
    <SupplierField label="GTIN (if assigned)"><input name="gtin" maxLength={50} defaultValue={binding?.gtin ?? ""} className={field} /></SupplierField>
    <SupplierField label="Manufacturer part number (if assigned)"><input name="mpn" maxLength={200} defaultValue={binding?.mpn ?? ""} className={field} /></SupplierField>
    <UrlCheckFields prefix="product" label="Product page evidence" existing={binding?.productCheck} now={now} />
    <UrlCheckFields prefix="image" label="Approved image evidence" existing={binding?.imageCheck} now={now} />
    <button type="submit" className={button}>Save item references</button>
  </fieldset><SupplierFeedback {...save} /></form>;
}

export function PrepareFeed({ data }: { data: ProductFeedDetail }) {
  const save = useWorkspaceSave("The reviewed feed could not be prepared."); const [route, setRoute] = useState("manual");
  return <form data-testid="feed-prepare" className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const body = { fingerprint: data.preview.fingerprint, route, ...(route === "integration" ? { providerKey: value(form, "providerKey") } : {}) };
    await save.save(root(data) + "/prepare", "POST", { ...body, requestKey: save.requestKey(body) }, "The exact reviewed feed is prepared. Delivery still needs confirmation.");
  }}><fieldset disabled={save.busy || !data.permissions.canDeliver || !data.preview.canPrepare} className="space-y-4"><legend className="sr-only">Prepare the exact reviewed feed</legend>
    <SupplierField label="Delivery route"><select name="route" value={route} onChange={(event) => setRoute(event.target.value)} className={field}><option value="manual">Manual Merchant Center file upload</option>{data.providers.length > 0 && <option value="integration">Permitted destination integration</option>}</select></SupplierField>
    {route === "integration" && <SupplierField label="Destination integration"><select name="providerKey" className={field}>{data.providers.map((provider) => <option key={provider.key} value={provider.key}>{provider.label}</option>)}</select></SupplierField>}
    <button type="submit" className={button}>Prepare reviewed feed</button>
  </fieldset><SupplierFeedback {...save} /></form>;
}

export function ConfirmFeedDelivery({ data, delivery, now, reconciliation = false }: { data: ProductFeedDetail; delivery: FeedDeliveryRecord; now: string; reconciliation?: boolean }) {
  const save = useWorkspaceSave("The delivery outcome could not be recorded."); const [confirmed, setConfirmed] = useState(false); const [outcome, setOutcome] = useState("delivered");
  return <form data-testid={reconciliation ? "feed-record-existing" : "feed-confirm"} className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    try {
      const body = { outcome, reference: value(form, "reference"), deliveredAt: instant(value(form, "deliveredAt")), fullReplacementConfirmed: confirmed, ...(outcome === "failed" ? { failureReason: value(form, "failureReason") } : {}), ...(reconciliation ? { reconcileExisting: true, reason: value(form, "reason") } : {}) };
      await save.save(root(data) + "/deliveries/" + delivery.id + "/confirm", "POST", { ...body, requestKey: save.requestKey(body) }, outcome === "failed" ? "Failed delivery recorded. The last successful delivery is retained." : "File delivery recorded. Product approval remains a separate destination result.");
    } catch { save.setError("Choose a valid actual delivery date and time."); }
  }}><fieldset disabled={save.busy} className="space-y-4"><legend className="sr-only">Record external file delivery</legend>
    {!reconciliation && <SupplierField label="Actual delivery outcome"><select name="outcome" value={outcome} onChange={(event) => setOutcome(event.target.value)} className={field}><option value="delivered">File received by destination</option><option value="failed">Delivery failed</option></select></SupplierField>}
    <SupplierField label="Destination upload or delivery reference"><input name="reference" required maxLength={1000} className={field} /></SupplierField>
    <SupplierField label="Actual delivery attempt time (UTC)"><input name="deliveredAt" type="datetime-local" step="0.001" required defaultValue={utcValue(now)} className={field} /></SupplierField>
    {reconciliation && <SupplierField label="Evidence that this exact file was already delivered"><textarea name="reason" required rows={3} maxLength={2000} className={field} /></SupplierField>}
    {outcome === "failed" && <SupplierField label="Failure reason and next action"><textarea name="failureReason" required rows={3} maxLength={2000} className={field} /></SupplierField>}
    {outcome === "delivered" && <label className="flex min-h-11 items-start gap-3 text-sm"><input name="fullReplacementConfirmed" type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required className="mt-1 size-5 shrink-0 accent-primary" /><span>I uploaded the complete reviewed file to this account and its owning data source, including removal of omitted items.</span></label>}
    <button type="submit" disabled={outcome === "delivered" && !confirmed} className={button}>{reconciliation ? "Record the existing delivery" : outcome === "failed" ? "Record failed delivery" : "Record successful delivery"}</button>
  </fieldset><SupplierFeedback {...save} /></form>;
}

export function FeedRetry({ data, delivery }: { data: ProductFeedDetail; delivery: FeedDeliveryRecord }) {
  const save = useWorkspaceSave("This feed attempt could not be resumed.");
  return <div className="mt-3"><button type="button" disabled={save.busy} className={button} onClick={async () => {
    const body = {}; await save.save(root(data) + "/deliveries/" + delivery.id + "/retry", "POST", { requestKey: save.requestKey(body) }, delivery.route === "manual" ? "The same reviewed file is ready for another manual delivery attempt." : "The saved delivery was queued for its safe recovery action.");
  }}>{delivery.status === "needs_reconciliation" ? "Check existing delivery outcome" : "Retry eligible delivery"}</button><SupplierFeedback {...save} /></div>;
}

export function FeedHealthForm({ data, delivery, now }: { data: ProductFeedDetail; delivery: FeedDeliveryRecord; now: string }) {
  const save = useWorkspaceSave("The destination health evidence could not be recorded."); const [kind, setKind] = useState("item_approval");
  return <form data-testid="feed-health" className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    try {
      const body = { feedItemId: value(form, "feedItemId") || null, kind, status: value(form, "status"), code: value(form, "code"), reference: value(form, "reference"), checkedAt: instant(value(form, "checkedAt")), notes: value(form, "notes") };
      await save.save(root(data) + "/deliveries/" + delivery.id + "/health", "POST", { ...body, requestKey: save.requestKey(body) }, "Health evidence recorded separately from file delivery.");
    } catch { save.setError("Choose a valid destination check date and time."); }
  }}><fieldset disabled={save.busy} className="space-y-4"><legend className="sr-only">Record the destination&apos;s item or public URL result</legend>
    <SupplierField label="Affected feed item"><select name="feedItemId" required className={field}><option value="">Choose an exact item</option>{delivery.itemIds.map((id) => { const item = data.preview.items.find((candidate) => candidate.id === id); return <option key={id} value={id}>{item ? `${item.sku} - ${item.title}` : id}</option>; })}</select></SupplierField>
    <SupplierField label="Evidence type"><select name="kind" value={kind} onChange={(event) => setKind(event.target.value)} className={field}><option value="item_approval">Destination item approval</option><option value="product_url">Public product URL</option><option value="image_url">Public image URL</option></select></SupplierField>
    <SupplierField label="Destination result"><select key={kind} name="status" className={field}>{kind === "item_approval" ? <><option value="pending">Pending destination review</option><option value="approved">Item approved</option><option value="disapproved">Item disapproved</option></> : <><option value="unknown">Not checked</option><option value="ok">Working</option><option value="broken">Broken or unavailable</option></>}</select></SupplierField>
    <SupplierField label="Destination issue code (if supplied)"><input name="code" maxLength={200} className={field} /></SupplierField>
    <SupplierField label="Health evidence reference"><input name="reference" required maxLength={1000} className={field} /></SupplierField>
    <SupplierField label="Checked at (UTC)"><input name="checkedAt" type="datetime-local" step="0.001" required defaultValue={utcValue(now)} className={field} /></SupplierField>
    <SupplierField label="Observed issue and next action"><textarea name="notes" rows={3} maxLength={2000} className={field} /></SupplierField>
    <button type="submit" className={button}>Record destination health</button>
  </fieldset><SupplierFeedback {...save} /></form>;
}

export function FeedHealthCheck({ data, delivery }: { data: ProductFeedDetail; delivery: FeedDeliveryRecord }) {
  const save = useWorkspaceSave("The destination health check could not be queued.");
  return <div className="mt-4"><button type="button" disabled={save.busy || delivery.healthStatus === "queued" || delivery.healthStatus === "running"} className={button} onClick={async () => {
    const body = {}; await save.save(root(data) + "/deliveries/" + delivery.id + "/health-check", "POST", { requestKey: save.requestKey(body) }, "Destination health check queued separately from delivery.");
  }}>Check destination health</button><SupplierFeedback {...save} /></div>;
}
