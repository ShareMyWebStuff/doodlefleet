import { SHOP_CHECKLIST_DETAIL_FIELDS } from "@/lib/workspaces/shop-checklist-policy";

export const CHECK_STATUS: Record<string, string> = {
  draft: "Merchant action outstanding", pending: "Awaiting reviewer", accepted: "Reviewer accepted", changes_requested: "Changes requested", superseded: "Superseded", needs_completion: "Merchant action outstanding",
};
export const CHECK_ITEMS: Record<string, { title: string; action: string; evidence: string }> = {
  "04.01": { title: "Account and domain ownership", action: "Record the shop, domain and provider account owners, and each person's delegated access.", evidence: "A short reference to the merchant's ownership and delegated-access record." },
  "04.02": { title: "External identity or payment verification", action: "The merchant completes the identity or payment check on the provider's own website.", evidence: "The completion date and a non-sensitive confirmation reference. Do not copy identity documents or payment details." },
  "04.04": { title: "Payouts and supplier billing", action: "Name who receives marketplace payouts and who is responsible for supplier charges.", evidence: "A short reference confirming the responsible people. Bank account numbers and card details are not needed." },
  "04.05": { title: "Delivery, returns and cancellation policies", action: "Record the exact policies and versions applicable to this shop and sales market.", evidence: "A reference to the merchant's saved or published policy wording. Review covers the versions shown here." },
  "04.07": { title: "Recovery and revoking access", action: "Record the recovery contact and the person able to revoke access on the provider's website.", evidence: "A non-sensitive reference confirming responsibility. Passwords and recovery codes stay with the provider." },
  "04.09": { title: "Trader and product information by market", action: "Record the trader and product information for this intended sales market and name the responsible reviewer.", evidence: "A reference identifying the information prepared for this shop and market. The named reviewer assesses this submitted version." },
};
export const DETAIL_LABELS: Record<string, string> = Object.fromEntries(Object.values(SHOP_CHECKLIST_DETAIL_FIELDS).flatMap((fields) => fields.map((field) => [field.name, field.label])));
