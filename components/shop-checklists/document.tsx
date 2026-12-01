import type { createShopChecklistService } from "@/lib/workspaces/shop-checklists";
import { SHOP_CHECKLIST_DETAIL_FIELDS, type ShopChecklistSourceId } from "@/lib/workspaces/shop-checklist-policy";
import { CHECK_STATUS } from "@/components/shop-checklists/labels";

export type ChecklistData = Awaited<ReturnType<ReturnType<typeof createShopChecklistService>["getItem"]>>;
export type ChecklistVersion = NonNullable<ChecklistData["selectedVersion"]>;
export const checklistLink = "inline-flex min-h-11 items-center text-primary underline underline-offset-4 [overflow-wrap:anywhere]";
export const checklistText = "whitespace-pre-wrap [overflow-wrap:anywhere]";
export function checklistPath(workspaceId: string, shopId: string) { return `/workspaces/${encodeURIComponent(workspaceId)}/shops/${encodeURIComponent(shopId)}/checklist`; }
export function CheckTime({ value }: { value: Date | string }) {
  const date = new Date(value);
  return <time dateTime={date.toISOString()}>{date.toISOString().replace("T", " ").slice(0, 19)} UTC</time>;
}
export function ChecklistDetails({ sourceId, details }: { sourceId: string; details: Record<string, string | null> }) {
  const fields = SHOP_CHECKLIST_DETAIL_FIELDS[sourceId as ShopChecklistSourceId] ?? [];
  return <dl className="mt-4 space-y-4">{fields.map((field) => <div key={field.name}><dt className="text-sm text-muted-foreground">{field.label}</dt><dd className={"mt-1 " + checklistText}>{field.options?.find((option) => option.value === details[field.name])?.label ?? details[field.name] ?? "Not recorded"}</dd></div>)}</dl>;
}
export function ProviderDestination({ service, url }: { service: string | null; url: string | null }) {
  return <div className="mt-4 rounded-lg bg-muted p-4"><h3 className="font-semibold">Where the external step takes place</h3><p className={"mt-2 text-sm " + checklistText}>{service ?? "The merchant still needs to record the relevant provider or website."}</p>{url && <a href={url} target="_blank" rel="noopener noreferrer" className={checklistLink}>Open provider website<span className="sr-only"> (opens in a new tab)</span></a>}<p className="mt-2 text-xs text-muted-foreground">The merchant performs external actions on that provider’s website. Recording this checklist does not authorise a marketplace connection.</p></div>;
}
export function MerchantRecord({ version }: { version: ChecklistVersion }) {
  return <section className="mt-5 rounded-lg border p-4" aria-label="Merchant-reported completion"><h3 className="font-semibold">Merchant-reported completion</h3><p className="mt-3 text-sm">{version.merchant.disposition === "not_applicable" ? "Reported not applicable" : "Reported completed"} · <time dateTime={version.merchant.completionDate}>{version.merchant.completionDate}</time></p>
    {version.merchant.evidenceReference && <p className={"mt-3 text-sm " + checklistText}>Evidence reference: {version.merchant.evidenceReference}</p>}{version.merchant.notApplicableReason && <p className={"mt-3 text-sm " + checklistText}>Not-applicable reason: {version.merchant.notApplicableReason}</p>}
    <p className="mt-3 text-xs text-muted-foreground">Recorded by {version.merchant.actorName} · <CheckTime value={version.merchant.recordedAt} /></p><p className="mt-3 text-sm text-muted-foreground">This is the merchant’s report. Reviewer acceptance is recorded separately.</p>
  </section>;
}
export function ChecklistVersionDocument({ version }: { version: ChecklistVersion }) {
  return <div><p className="mt-3 font-medium [overflow-wrap:anywhere]">Shop: {version.snapshot.shop.name}</p><p className="mt-2 font-medium">Market: {version.snapshot.market.label} ({version.snapshot.market.code})</p><p className="mt-2 text-sm">{version.snapshot.sourceId} · {version.snapshot.title}</p><p className="mt-2 text-sm">Named reviewer: {version.reviewer.name}</p>
    <ChecklistDetails sourceId={version.snapshot.sourceId} details={version.snapshot.details} /><ProviderDestination service={version.snapshot.externalService} url={version.snapshot.externalUrl} /><MerchantRecord version={version} />
    <section className="mt-5 border-l-2 border-primary pl-4" aria-label="Reviewer decision"><h3 className="font-semibold">Reviewer decision</h3>{version.decision ? <><p className="mt-3 text-sm">{CHECK_STATUS[version.decision.decision]} by {version.decision.actorName}</p><p className="mt-2 text-xs text-muted-foreground"><CheckTime value={version.decision.createdAt} /></p><p className={"mt-3 text-sm " + checklistText}>{version.decision.comments || "No additional comments."}</p></> : <p className="mt-3 text-sm text-muted-foreground">{version.status === "pending" ? "Awaiting an explicit decision on this version." : "This version has no reviewer acceptance."}</p>}</section>
  </div>;
}
