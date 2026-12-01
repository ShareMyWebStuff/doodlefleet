import type { ServicePlanTerms } from "@/lib/service-plans/policy";

export const PLAN_STATUS_LABELS: Record<string, string> = {
  not_started: "Not started",
  draft: "Draft", pending: "Awaiting merchant review", changes_requested: "Changes requested", accepted: "Accepted", superseded: "Superseded",
};
export const PLAN_TERM_LABELS: Record<keyof ServicePlanTerms, string> = {
  package: "Package", goals: "Goals", includedWork: "Included work", excludedWork: "Excluded work",
  deliverables: "Deliverables", milestones: "Milestones and dates", responsibilities: "Responsibilities",
  serviceHours: "Service hours", responseTargets: "Response targets", escalationContact: "Escalation contact",
  feeAmount: "Service fee", currency: "Currency", feeBasis: "Fee basis and terms",
  listingAllowance: "Included listings", revisionAllowance: "Revisions per listing",
  publicationAuthority: "Who may authorise publication", spendingAuthority: "Who may authorise spending",
  refundAuthority: "Who may authorise refunds", spendLimitAmount: "Total spending limit",
  advertisingSpendLimitAmount: "Advertising spending limit", refundLimitAmount: "Refund limit",
};
export const PLAN_FIELD_GROUPS: { title: string; fields: (keyof ServicePlanTerms)[] }[] = [
  { title: "Package and goals", fields: ["package", "goals"] },
  { title: "Scope and delivery", fields: ["includedWork", "excludedWork", "deliverables", "milestones", "responsibilities"] },
  { title: "Working arrangements", fields: ["serviceHours", "responseTargets", "escalationContact"] },
  { title: "Fees and allowances", fields: ["feeAmount", "currency", "feeBasis", "listingAllowance", "revisionAllowance"] },
  { title: "Authority and limits", fields: ["publicationAuthority", "spendingAuthority", "refundAuthority", "spendLimitAmount", "advertisingSpendLimitAmount", "refundLimitAmount"] },
];
