"use client";

import { useActionState, useLayoutEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { updateShopSetup } from "@/app/(seller)/workspaces/[workspaceId]/shops/[shopId]/setup/actions";
import { Button } from "@/components/ui/button";
import type { ShopSetupContent } from "@/lib/workspaces/shop-setup-policy";
import type { ShopSetupData } from "@/components/shops/presentation";

const control = "mt-2 block min-h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base";
const groupClass = "min-w-0 space-y-4 rounded-xl border bg-card p-5 sm:p-6";
// Cache Components hides visited routes with Activity. Reset the whole form
// (including useActionState) on exit so returning to a shop uses saved values.
function useShopFormVisitKey(initialKey: string) {
  const [key, setKey] = useState(initialKey);
  useLayoutEffect(() => () => setKey(crypto.randomUUID()), []);
  return key;
}
function Field({ label, name, value, onChange, multiline = false, maxLength = 4000, required = false, help }: {
  label: string; name: string; value: string; onChange: (value: string) => void; multiline?: boolean; maxLength?: number; required?: boolean; help?: string;
}) {
  return <label className="block text-sm font-medium">{label}<span className="ml-2 text-xs font-normal text-muted-foreground">Edited in DoodleFleet</span>
    {multiline ? <textarea name={name} value={value} onChange={(event) => onChange(event.target.value)} rows={3} maxLength={maxLength} required={required} className={control} /> : <input name={name} value={value} onChange={(event) => onChange(event.target.value)} maxLength={maxLength} required={required} autoComplete="off" className={control} />}
    {help && <span className="mt-1 block text-xs font-normal text-muted-foreground">{help}</span>}
  </label>;
}
function move<T>(items: T[], index: number, change: number) {
  const updated = [...items];
  const destination = index + change;
  if (destination < 0 || destination >= items.length) return items;
  [updated[index], updated[destination]] = [updated[destination], updated[index]];
  return updated;
}
function RowActions({ label, index, count, onMove, onRemove }: { label: string; index: number; count: number; onMove: (change: number) => void; onRemove: () => void }) {
  return <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="icon" className="size-11" disabled={index === 0} aria-label={`Move ${label} up`} onClick={() => onMove(-1)}><ArrowUp aria-hidden="true" /></Button><Button type="button" variant="outline" size="icon" className="size-11" disabled={index === count - 1} aria-label={`Move ${label} down`} onClick={() => onMove(1)}><ArrowDown aria-hidden="true" /></Button><Button type="button" variant="outline" className="min-h-11" aria-label={`Remove ${label}`} onClick={onRemove}><Trash2 aria-hidden="true" />Remove</Button></div>;
}
function FormMeta({ workspaceId, shopId, action }: { workspaceId: string; shopId: string; action: string }) {
  return <><input type="hidden" name="workspaceId" value={workspaceId} /><input type="hidden" name="shopId" value={shopId} /><input type="hidden" name="action" value={action} /></>;
}

type ConfigurationProps = { data: ShopSetupData; workspaceId: string; policies: ReactNode };
export function ShopConfigurationForm(props: ConfigurationProps) {
  const key = useShopFormVisitKey(props.data.shop.id + ":" + props.data.configuration.revision);
  return <ShopConfigurationFields key={key} {...props} />;
}
function ShopConfigurationFields({ data, workspaceId, policies }: ConfigurationProps) {
  const [state, formAction, pending] = useActionState(updateShopSetup, {});
  const [channel, setChannel] = useState(data.configuration.channel);
  const [content, setContent] = useState<ShopSetupContent>(data.configuration.content);
  return <form action={formAction} data-shop-action="save" className="mt-6 space-y-5">
    <FormMeta workspaceId={workspaceId} shopId={data.shop.id} action="save" /><input type="hidden" name="revision" value={data.configuration.revision} />
    <fieldset disabled={pending} className="min-w-0 space-y-5 disabled:opacity-60">
      <section className={groupClass}><h2 className="text-xl font-semibold">Shop and channel</h2><p className="text-sm font-medium [overflow-wrap:anywhere]">{data.shop.name}</p><Field name="channel" label="Intended sales channel" value={channel} onChange={setChannel} maxLength={40} required help="For example Etsy or Shopify. This local choice does not create or authorise a connection." /></section>
      <section id="shop-sections" className={groupClass} aria-labelledby="shop-sections-heading"><h2 id="shop-sections-heading" className="text-xl font-semibold">Shop sections</h2><p className="text-sm text-muted-foreground">Set the order buyers should see, then apply or check it on the channel.</p>
        {content.sections.length ? <ol className="space-y-4">{content.sections.map((section, index) => <li key={section.id} className="min-w-0 space-y-3 rounded-lg border p-4"><input type="hidden" name="sectionId" value={section.id} /><Field name="sectionTitle" label={`Section ${index + 1}`} value={section.title} onChange={(title) => setContent((old) => ({ ...old, sections: old.sections.map((row) => row.id === section.id ? { ...row, title } : row) }))} maxLength={120} required /><RowActions label={section.title || `section ${index + 1}`} index={index} count={content.sections.length} onMove={(change) => setContent((old) => ({ ...old, sections: move(old.sections, index, change) }))} onRemove={() => setContent((old) => ({ ...old, sections: old.sections.filter((row) => row.id !== section.id) }))} /></li>)}</ol> : <p className="text-sm text-muted-foreground">No sections added yet.</p>}
        <Button type="button" variant="outline" className="min-h-11" disabled={content.sections.length >= 50} onClick={() => setContent((old) => ({ ...old, sections: [...old.sections, { id: crypto.randomUUID(), title: "" }] }))}>Add section</Button>
      </section>
      <section id="shop-branding" className={groupClass} aria-labelledby="shop-branding-heading"><h2 id="shop-branding-heading" className="text-xl font-semibold">Branding</h2><Field name="logoReference" label="Logo reference" value={content.branding.logoReference ?? ""} onChange={(logoReference) => setContent((old) => ({ ...old, branding: { ...old.branding, logoReference } }))} maxLength={1000} help="Identify the existing logo file or asset reference to use." /><Field name="bannerReference" label="Banner reference" value={content.branding.bannerReference ?? ""} onChange={(bannerReference) => setContent((old) => ({ ...old, branding: { ...old.branding, bannerReference } }))} maxLength={1000} help="Apply the artwork on the channel, then check its desktop and mobile crop." /></section>
      <section id="shop-about" className={groupClass} aria-labelledby="shop-about-heading"><h2 id="shop-about-heading" className="text-xl font-semibold">About and FAQs</h2><Field name="aboutText" label="About this shop" value={content.about.text ?? ""} onChange={(text) => setContent((old) => ({ ...old, about: { ...old.about, text } }))} multiline maxLength={8000} />
        <h3 className="font-semibold">FAQs in buyer-facing order</h3>{content.about.faqs.length ? <ol className="space-y-4">{content.about.faqs.map((faq, index) => <li key={faq.id} className="min-w-0 space-y-3 rounded-lg border p-4"><input type="hidden" name="faqId" value={faq.id} /><Field name="faqQuestion" label={`FAQ ${index + 1} question`} value={faq.question} onChange={(question) => setContent((old) => ({ ...old, about: { ...old.about, faqs: old.about.faqs.map((row) => row.id === faq.id ? { ...row, question } : row) } }))} maxLength={300} required /><Field name="faqAnswer" label="FAQ answer" value={faq.answer} onChange={(answer) => setContent((old) => ({ ...old, about: { ...old.about, faqs: old.about.faqs.map((row) => row.id === faq.id ? { ...row, answer } : row) } }))} multiline required /><RowActions label={faq.question || `FAQ ${index + 1}`} index={index} count={content.about.faqs.length} onMove={(change) => setContent((old) => ({ ...old, about: { ...old.about, faqs: move(old.about.faqs, index, change) } }))} onRemove={() => setContent((old) => ({ ...old, about: { ...old.about, faqs: old.about.faqs.filter((row) => row.id !== faq.id) } }))} /></li>)}</ol> : <p className="text-sm text-muted-foreground">No FAQs added yet.</p>}
        <Button type="button" variant="outline" className="min-h-11" disabled={content.about.faqs.length >= 25} onClick={() => setContent((old) => ({ ...old, about: { ...old.about, faqs: [...old.about.faqs, { id: crypto.randomUUID(), question: "", answer: "" }] } }))}>Add FAQ</Button>
      </section>
      {policies}
      <section id="shop-delivery" className={groupClass} aria-labelledby="shop-delivery-heading"><h2 id="shop-delivery-heading" className="text-xl font-semibold">Delivery and processing</h2><Field name="destinations" label="Delivery destinations or profile" value={content.delivery.destinations ?? ""} onChange={(destinations) => setContent((old) => ({ ...old, delivery: { ...old.delivery, destinations } }))} multiline help="For example a UK delivery profile, with its destinations and profile reference." /><Field name="processingEstimate" label="Processing estimate" value={content.delivery.processingEstimate ?? ""} onChange={(processingEstimate) => setContent((old) => ({ ...old, delivery: { ...old.delivery, processingEstimate } }))} multiline maxLength={2000} /></section>
      <section id="shop-options" className={groupClass} aria-labelledby="shop-options-heading"><h2 id="shop-options-heading" className="text-xl font-semibold">Product options</h2><p className="text-sm text-muted-foreground">Define offered sizes, frames or personalisation choices.</p>{content.productOptions.length ? <ol className="space-y-4">{content.productOptions.map((option, index) => <li key={option.id} className="min-w-0 space-y-3 rounded-lg border p-4"><input type="hidden" name="optionId" value={option.id} /><Field name="optionName" label={`Option ${index + 1} name`} value={option.name} onChange={(name) => setContent((old) => ({ ...old, productOptions: old.productOptions.map((row) => row.id === option.id ? { ...row, name } : row) }))} maxLength={120} required /><Field name="optionValues" label="Offered values (one per line)" value={option.values.join("\n")} onChange={(values) => setContent((old) => ({ ...old, productOptions: old.productOptions.map((row) => row.id === option.id ? { ...row, values: values.split("\n") } : row) }))} multiline required help="For example A3, or separate lines for Unframed and Oak-framed." /><RowActions label={option.name || `option ${index + 1}`} index={index} count={content.productOptions.length} onMove={(change) => setContent((old) => ({ ...old, productOptions: move(old.productOptions, index, change) }))} onRemove={() => setContent((old) => ({ ...old, productOptions: old.productOptions.filter((row) => row.id !== option.id) }))} /></li>)}</ol> : <p className="text-sm text-muted-foreground">No product options added yet.</p>}<Button type="button" variant="outline" className="min-h-11" disabled={content.productOptions.length >= 20} onClick={() => setContent((old) => ({ ...old, productOptions: [...old.productOptions, { id: crypto.randomUUID(), name: "", values: [] }] }))}>Add product option</Button></section>
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12">{pending ? "Saving…" : "Save shop setup"}</Button>
    </fieldset>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}
  </form>;
}

type ConfirmationProps = { workspaceId: string; shopId: string; group: string; fingerprint: string; requestKey: string; today: string };
export function ChannelConfirmationForm(props: ConfirmationProps) {
  const key = useShopFormVisitKey(props.requestKey);
  return <ChannelConfirmationFields key={key} {...props} requestKey={key} />;
}
function ChannelConfirmationFields({ workspaceId, shopId, group, fingerprint, requestKey, today }: ConfirmationProps) {
  const [state, formAction, pending] = useActionState(updateShopSetup, {});
  const [date, setDate] = useState(""); const [reference, setReference] = useState("");
  return <form action={formAction} data-shop-action="confirm" className="mt-4 space-y-4"><FormMeta workspaceId={workspaceId} shopId={shopId} action="confirm" /><input type="hidden" name="group" value={group} /><input type="hidden" name="fingerprint" value={fingerprint} /><input type="hidden" name="requestKey" value={requestKey} />
    <fieldset disabled={pending} className="min-w-0 space-y-4 disabled:opacity-60"><p className="text-xs font-medium text-primary">Completed on the channel</p><label className="block text-sm font-medium">Channel confirmation date<input name="confirmationDate" type="date" required max={today} value={date} onChange={(event) => setDate(event.target.value)} className={control} /></label><label className="block text-sm font-medium">Short channel confirmation reference<input name="reference" required maxLength={240} value={reference} onChange={(event) => setReference(event.target.value)} autoComplete="off" className={control} /></label><Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12">Record channel confirmation</Button></fieldset>{state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}
  </form>;
}

type ReviewProps = { data: ShopSetupData; workspaceId: string; requestKey: string; today: string };
export function BuyerReviewForm(props: ReviewProps) {
  const key = useShopFormVisitKey(props.requestKey);
  return <BuyerReviewFields key={key} {...props} requestKey={key} />;
}
function BuyerReviewFields({ data, workspaceId, requestKey, today }: ReviewProps) {
  const [state, formAction, pending] = useActionState(updateShopSetup, {});
  const [device, setDevice] = useState("desktop"); const [shopUrl, setShopUrl] = useState(""); const [date, setDate] = useState("");
  const [outcome, setOutcome] = useState("passed"); const [issues, setIssues] = useState(""); const [nextAction, setNextAction] = useState(""); const [followUp, setFollowUp] = useState("");
  return <form action={formAction} data-shop-action="review" className="mt-4 space-y-4"><FormMeta workspaceId={workspaceId} shopId={data.shop.id} action="review" /><input type="hidden" name="requestKey" value={requestKey} /><input type="hidden" name="fingerprint" value={data.buyerReviewFingerprint} />
    <fieldset disabled={pending} className="min-w-0 space-y-4 disabled:opacity-60"><p className="text-xs font-medium text-primary">Completed on the channel</p><label className="block text-sm font-medium">Device checked<select name="device" value={device} onChange={(event) => { setDevice(event.target.value); setFollowUp(""); }} className={control}><option value="desktop">Desktop</option><option value="mobile">Mobile</option></select></label>
      <label className="block text-sm font-medium">Buyer-facing shop URL reviewed<input name="shopUrl" type="url" required maxLength={2048} value={shopUrl} onChange={(event) => setShopUrl(event.target.value)} className={control} /></label><label className="block text-sm font-medium">Review date<input name="reviewDate" type="date" required max={today} value={date} onChange={(event) => setDate(event.target.value)} className={control} /></label>
      <label className="block text-sm font-medium">Follow up an earlier review<select name="followUpToId" value={followUp} onChange={(event) => setFollowUp(event.target.value)} className={control}><option value="">New check — no earlier review</option>{data.buyerReviews.records.filter((record) => record.device === device && record.channel === data.configuration.channel).map((record) => <option key={record.id} value={record.id}>{record.reviewDate} · {record.outcome === "passed" ? "Passed" : "Issues found"}</option>)}</select></label>
      <label className="block text-sm font-medium">Outcome<select name="outcome" value={outcome} onChange={(event) => setOutcome(event.target.value)} className={control}><option value="passed">Passed</option><option value="issues">Issues found</option></select></label><label className="block text-sm font-medium">Findings, issues or resolution notes<textarea name="issues" value={issues} onChange={(event) => setIssues(event.target.value)} required={outcome === "issues"} rows={3} maxLength={4000} className={control} /></label><label className="block text-sm font-medium">Follow-up action<textarea name="nextAction" value={nextAction} onChange={(event) => setNextAction(event.target.value)} required={outcome === "issues"} rows={3} maxLength={2000} className={control} /></label>
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12">Record buyer review</Button>
    </fieldset>{state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}
  </form>;
}
