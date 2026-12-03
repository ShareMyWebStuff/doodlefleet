export const APPROVAL_STATUSES = ["pending", "approved", "changes_requested", "superseded"] as const;
export const LAUNCH_APPROVAL_SUBJECTS = ["launch_spend", "launch_signoff"] as const;
export function isLaunchApprovalSubject(value: string): value is typeof LAUNCH_APPROVAL_SUBJECTS[number] { return (LAUNCH_APPROVAL_SUBJECTS as readonly string[]).includes(value); }
export type ApprovalStatus = typeof APPROVAL_STATUSES[number];
export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus | "needs_review", string> = {
  needs_review: "Needs review", pending: "Pending review", approved: "Approved", changes_requested: "Changes requested", superseded: "Superseded",
};
export type ApprovalFilters = { view: "all" | "mine" | "history" };
export class ApprovalPolicyError extends Error {
  readonly status = 400;
  constructor(message: string) { super(message); this.name = "ApprovalPolicyError"; }
}
export function parseApprovalFilters(input?: unknown): ApprovalFilters {
  if (input === undefined) return { view: "all" };
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
    throw new ApprovalPolicyError("Provide valid approval filters.");
  }
  if (Object.keys(input).some((key) => key !== "view")) throw new ApprovalPolicyError("Unsupported approval filter.");
  const view = (input as Record<string, unknown>).view;
  if (view === undefined || view === "") return { view: "all" };
  if (view !== "all" && view !== "mine" && view !== "history") throw new ApprovalPolicyError("Choose a valid approvals view.");
  return { view };
}

export const CUSTOMER_REPLACEMENT_SUBJECT="customer_replacement";
export const ORDER_REFUND_SUBJECT="order_refund";
export const PRIVATE_APPROVAL_SUBJECTS=[...LAUNCH_APPROVAL_SUBJECTS,CUSTOMER_REPLACEMENT_SUBJECT,ORDER_REFUND_SUBJECT] as const;
