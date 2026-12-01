import { ChecklistActionForm, type ChecklistField, type ChecklistGroup } from "@/components/shop-checklists/forms";
import { CHECK_ITEMS } from "@/components/shop-checklists/labels";
import { ProviderDestination, type ChecklistData } from "@/components/shop-checklists/document";
import { SHOP_CHECKLIST_DETAIL_FIELDS, SHOP_CHECKLIST_POLICY_KINDS, type ShopChecklistSourceId } from "@/lib/workspaces/shop-checklist-policy";
import { taskToday } from "@/lib/workspaces/task-policy";

const card = "min-w-0 rounded-xl border bg-card p-5 sm:p-6";
export function ChecklistEditor({ data, workspaceId }: { data: ChecklistData; workspaceId: string }) {
  const common = { workspaceId, shopId: data.shop.id, itemId: data.item.id };
  const fields: ChecklistField[] = SHOP_CHECKLIST_DETAIL_FIELDS[data.item.sourceId as ShopChecklistSourceId].map((field) => ({
    name: "detail." + field.name, label: field.label, value: data.item.details[field.name], options: field.options,
    type: field.options ? "select" : field.name.endsWith("Version") ? "text" : "textarea", maxLength: field.maxLength,
    help: field.name.endsWith("NotApplicableReason") ? "Required if this policy is not applicable to this shop and market." : field.name.endsWith("Terms") ? "Save the exact wording for this version, so the reviewer can retrieve it later." : undefined,
  }));
  const groups: ChecklistGroup[] = data.item.sourceId === "04.05" ? SHOP_CHECKLIST_POLICY_KINDS.map((kind) => ({ title: kind[0].toUpperCase() + kind.slice(1) + " policy", fields: fields.filter((field) => field.name.startsWith("detail." + kind)) })) : [{ title: "Ownership, responsibility and review information", fields }];
  groups.push({ title: "External step and reviewer", fields: [
    { name: "externalService", label: "Relevant provider or website", value: data.item.externalService, maxLength: 200, help: "Name where the merchant performs or checks the external action." },
    { name: "externalUrl", label: "Provider website address (optional)", type: "url", value: data.item.externalUrl, maxLength: 2048, help: "Use a public destination address. Leave sign-in tokens, recovery links and credentials out." },
    { name: "reviewerId", label: "Named responsible reviewer for this item", type: "select", value: data.options.reviewers.some((person) => person.id === data.item.reviewer?.id) ? data.item.reviewer!.id : "", options: [{ value: "", label: "Choose a reviewer before reporting completion" }, ...data.options.reviewers.map((person) => ({ value: person.id, label: person.name + " (" + person.role + ")" }))], help: "A Reviewer receives access only to this item. Saving does not record acceptance." },
  ] });
  return <div className="mt-6 space-y-5"><section className={card} aria-labelledby="edit-check-heading"><h2 id="edit-check-heading" className="text-xl font-semibold">Merchant working record</h2><p className="mt-3 text-sm text-muted-foreground">Save incomplete information and return later. Changing a reviewed record requires a fresh completion and review.</p><ProviderDestination service={data.item.externalService} url={data.item.externalUrl} /><ChecklistActionForm key={"save:" + data.item.revision} {...common} action="save" meta={{ revision: data.item.revision }} label="Save working record" groups={groups} /></section>
    {data.permissions.canSubmit && <section className={card} aria-labelledby="complete-check-heading"><h2 id="complete-check-heading" className="text-xl font-semibold">Record merchant completion</h2><p className="mt-3 font-medium [overflow-wrap:anywhere]">{data.shop.name} · {data.market.label} ({data.market.code})</p><p className="mt-3 text-sm">{CHECK_ITEMS[data.item.sourceId]?.evidence}</p><p className="mt-3 text-sm text-muted-foreground">Only the workspace owner can make this report. The named reviewer then assesses the submitted version.</p><ChecklistActionForm key={"complete:" + data.item.revision} {...common} action="complete" meta={{ revision: data.item.revision }} label="Record merchant completion and send for review" fields={[
      { name: "disposition", label: "Merchant report", type: "select", value: "completed", options: [{ value: "completed", label: "External action completed / record prepared" }, { value: "not_applicable", label: "Not applicable — give a reason" }] },
      { name: "completionDate", label: "Completion or not-applicable assessment date", type: "date", required: true, max: taskToday() },
      { name: "evidenceReference", label: "Short, non-sensitive evidence reference", maxLength: 240, help: "Required for completion. Identify a confirmation or saved record; do not paste documents, passwords, recovery codes or full banking details." },
      { name: "notApplicableReason", label: "Reason this checklist item is not applicable", type: "textarea", maxLength: 1000, help: "Required for a not-applicable report. The reviewer assesses the reason separately." },
    ]} /></section>}
    {data.selectedVersion?.sourceRevision === data.item.revision && <section className={card}><h2 className="text-xl font-semibold">Correct completion evidence</h2><p className="mt-3 text-sm text-muted-foreground">Reopen this record to correct a date or reference without rewriting earlier evidence or decisions. Then report completion again for a fresh review.</p><ChecklistActionForm {...common} action="reopen" meta={{ revision: data.item.revision }} label="Reopen merchant completion to correct evidence" /></section>}
  </div>;
}
