// Shared presentation/validation policy. This module has no server imports and
// may be used by client forms without exposing operational data.
export const CHECKLIST_ITEMS = [
  {
    id: "01.07",
    title: "Collect existing business assets",
    taskTitle: "Collect master artwork for this draft",
    expectedEvidence: "Record the location of the master artwork and confirm the file and version to use for this draft.",
  },
  {
    id: "04.08",
    title: "Record ongoing account obligations",
    taskTitle: "Record obligations for this draft",
    expectedEvidence: "Link an obligations note covering the ongoing account requirements relevant to this draft.",
  },
  {
    id: "16.03",
    title: "Run multi-client work queues",
    taskTitle: "Prepare this draft's queue handoff",
    expectedEvidence: "Record the handoff, current state and next person or action for this draft.",
  },
] as const;

export const TASK_STATUSES = ["open", "in_progress", "waiting_on_client", "blocked", "completed"] as const;
export type TaskStatus = typeof TASK_STATUSES[number];
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  open: "Open", in_progress: "In progress", waiting_on_client: "Waiting on client", blocked: "Blocked", completed: "Completed",
};
export const TASK_VIEWS = ["all", "mine", "unassigned", "overdue", "waiting"] as const;
export type TaskView = typeof TASK_VIEWS[number];
export type TaskFilters = { view: TaskView; assignee?: string; status?: TaskStatus; dueFrom?: string; dueTo?: string };

export class TaskPolicyError extends Error {
  readonly status = 400;
  constructor(message: string) { super(message); this.name = "TaskPolicyError"; }
}

// Due dates are calendar days, not timestamps. UTC midnight is used only for
// transport to PostgreSQL DATE; the overdue boundary is Europe/London today.
export function validateTaskDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) {
    throw new TaskPolicyError("Use a valid date in YYYY-MM-DD format.");
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TaskPolicyError("Use a valid date in YYYY-MM-DD format.");
  }
  return value;
}

export function parseTaskFilters(input?: unknown): TaskFilters {
  if (input === undefined) return { view: "all" };
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
    throw new TaskPolicyError("Provide valid work filters.");
  }
  const allowed = new Set(["view", "assignee", "status", "dueFrom", "dueTo"]);
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!allowed.has(key)) throw new TaskPolicyError(`Unsupported work filter: ${key}.`);
    if (value === undefined) continue;
    if (typeof value !== "string") throw new TaskPolicyError("Use one text value for each work filter.");
    if (value.trim()) values[key] = value.trim();
  }
  const view = values.view ?? "all";
  if (!(TASK_VIEWS as readonly string[]).includes(view)) throw new TaskPolicyError("Choose a valid work view.");
  if (values.status && !(TASK_STATUSES as readonly string[]).includes(values.status)) throw new TaskPolicyError("Choose a valid task status.");
  if (values.assignee && values.assignee.length > 200) throw new TaskPolicyError("Choose a valid assignee.");
  const dueFrom = values.dueFrom ? validateTaskDate(values.dueFrom) : undefined;
  const dueTo = values.dueTo ? validateTaskDate(values.dueTo) : undefined;
  if (dueFrom && dueTo && dueFrom > dueTo) throw new TaskPolicyError("The due date range must end on or after its start.");
  return {
    view: view as TaskView,
    ...(values.assignee ? { assignee: values.assignee } : {}),
    ...(values.status ? { status: values.status as TaskStatus } : {}),
    ...(dueFrom ? { dueFrom } : {}), ...(dueTo ? { dueTo } : {}),
  };
}

// Return the query component without a leading question mark.
export function taskQueryString(filters: TaskFilters): string {
  const valid = parseTaskFilters(filters);
  const query = new URLSearchParams();
  if (valid.view !== "all") query.set("view", valid.view);
  if (valid.assignee) query.set("assignee", valid.assignee);
  if (valid.status) query.set("status", valid.status);
  if (valid.dueFrom) query.set("dueFrom", valid.dueFrom);
  if (valid.dueTo) query.set("dueTo", valid.dueTo);
  return query.toString();
}

export function taskToday(now: Date = new Date()): string {
  if (!Number.isFinite(now.getTime())) throw new TaskPolicyError("A valid current date is required.");
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find((value) => value.type === name)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function isTaskOverdue(task: { dueDate: string | null; status: TaskStatus }, now: Date = new Date()): boolean {
  return task.status !== "completed" && task.dueDate !== null && task.dueDate < taskToday(now);
}
// Launch evidence includes spend and order checks outside delegated task grants.
export const LAUNCH_TASK_KIND = "launch_checklist";
export const ORDER_HOLD_TASK_KIND = "order_hold";
export const CUSTOMER_CASE_TASK_KIND = "customer_case";
export const CATALOGUE_IMPACT_TASK_KIND = "catalogue_impact";
export const SOCIAL_COMMENT_TASK_KIND = "social_comment";
export const PAID_CAMPAIGN_TASK_KIND = "paid_review";
export const EBAY_PILOT_TASK_KIND = "ebay_pilot";
export type EbayPilotWorkContext = { pilotId: string; shopId: string; discrepancyId: string; href: string };
export function readEbayPilotWorkContext(value: unknown, workspaceId: string): EbayPilotWorkContext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (![row.pilotId, row.shopId, row.discrepancyId].every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/u.test(id))) return null;
  return { pilotId: row.pilotId as string, shopId: row.shopId as string, discrepancyId: row.discrepancyId as string, href: `/workspaces/${encodeURIComponent(workspaceId)}/shops/${encodeURIComponent(row.shopId as string)}/connections/ebay-pilot` };
}
export const STOREFRONT_PILOT_TASK_KIND = "storefront_pilot";
export type StorefrontPilotWorkContext = { pilotId: string; shopId: string; issueId: string; href: string };
export function readStorefrontPilotWorkContext(value: unknown, workspaceId: string): StorefrontPilotWorkContext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (![row.pilotId, row.shopId, row.issueId].every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/u.test(id))) return null;
  return { pilotId: row.pilotId as string, shopId: row.shopId as string, issueId: row.issueId as string, href: `/workspaces/${encodeURIComponent(workspaceId)}/shops/${encodeURIComponent(row.shopId as string)}/storefront-pilot` };
}
export const SERVICE_QUALITY_TASK_KIND = "service_quality";
export type ServiceQualityWorkContext = { engagementId: string; reviewId: string; procedureVersionId: string | null; href: string };
export function readServiceQualityWorkContext(value: unknown): ServiceQualityWorkContext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (![row.engagementId, row.reviewId].every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/u.test(id)) || row.procedureVersionId !== null && (typeof row.procedureVersionId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/u.test(row.procedureVersionId))) return null;
  return { engagementId: row.engagementId as string, reviewId: row.reviewId as string, procedureVersionId: row.procedureVersionId as string | null, href: `/service/assigned-work/workload/${encodeURIComponent(row.engagementId as string)}#quality-${encodeURIComponent(row.reviewId as string)}` };
}
export type PaidCampaignWorkContext = { campaignId: string; breachId: string; kind: "cap" | "performance"; href: string };
export function readPaidCampaignWorkContext(value: unknown, workspaceId: string): PaidCampaignWorkContext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (![row.campaignId, row.breachId].every(id => typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/u.test(id)) || !["cap", "performance"].includes(String(row.kind))) return null;
  return { campaignId: row.campaignId as string, breachId: row.breachId as string, kind: row.kind as "cap" | "performance", href: `/workspaces/${encodeURIComponent(workspaceId)}/paid-campaigns/${encodeURIComponent(row.campaignId as string)}` };
}
export type SocialPostWorkContext = { attemptId: string; commentId: string; entryId: string; href: string };
export function readSocialPostWorkContext(value: unknown, workspaceId: string): SocialPostWorkContext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (![row.attemptId, row.commentId, row.entryId].every((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/u.test(id))) return null;
  return { attemptId: row.attemptId as string, commentId: row.commentId as string, entryId: row.entryId as string, href: `/workspaces/${encodeURIComponent(workspaceId)}/content-calendar/entries/${encodeURIComponent(row.entryId as string)}/publication#comment-${encodeURIComponent(row.commentId as string)}` };
}

export type CatalogueImpactWorkContext = { previewId: string; subjectKind: string; subjectId: string; href: string };
export function readCatalogueImpactWorkContext(value: unknown, workspaceId: string): CatalogueImpactWorkContext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (![row.previewId, row.subjectId].every((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/u.test(id)) || typeof row.subjectKind !== "string" || !["variant", "scene_revision", "print_revision", "artwork_version", "template_version"].includes(row.subjectKind)) return null;
  return { previewId: row.previewId as string, subjectKind: row.subjectKind, subjectId: row.subjectId as string, href: `/workspaces/${encodeURIComponent(workspaceId)}/catalogue-impact/${encodeURIComponent(row.previewId as string)}` };
}
export const OWNER_ONLY_TASK_KINDS = [LAUNCH_TASK_KIND, ORDER_HOLD_TASK_KIND, CUSTOMER_CASE_TASK_KIND] as const;
export function isOwnerOnlyTaskKind(kind: string) { return (OWNER_ONLY_TASK_KINDS as readonly string[]).includes(kind); }
export type OrderHoldWorkContext = { orderId: string; lineId: string; holdId: string; href: string };
export function readOrderHoldWorkContext(value: unknown, workspaceId: string): OrderHoldWorkContext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const context = value as Record<string, unknown>;
  if (![context.orderId, context.lineId, context.holdId].every((id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,200}$/u.test(id))) return null;
  return { orderId: context.orderId as string, lineId: context.lineId as string, holdId: context.holdId as string, href: `/workspaces/${encodeURIComponent(workspaceId)}/orders/${encodeURIComponent(context.orderId as string)}#hold-${encodeURIComponent(context.holdId as string)}` };
}
export type LaunchWorkContext = { pilotId: string; shopId: string; checklistId: string; defectId: string | null; href: string };
export function readLaunchWorkContext(value: unknown, workspaceId: string): LaunchWorkContext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const context = value as Record<string, unknown>;
  if (![context.pilotId, context.shopId, context.checklistId].every((id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,200}$/u.test(id))) return null;
  if (context.defectId !== undefined && context.defectId !== null && (typeof context.defectId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/u.test(context.defectId))) return null;
  return { pilotId: context.pilotId as string, shopId: context.shopId as string, checklistId: context.checklistId as string, defectId: context.defectId as string | null ?? null, href: `/workspaces/${encodeURIComponent(workspaceId)}/launch-checklists/${encodeURIComponent(context.pilotId as string)}` };
}

export type CustomerCaseWorkContext={caseId:string;shopId:string;href:string};
export function readCustomerCaseWorkContext(value:unknown,workspaceId:string):CustomerCaseWorkContext|null{if(!value||typeof value!=="object"||Array.isArray(value))return null;const context=value as Record<string,unknown>;if(![context.caseId,context.shopId].every((item)=>typeof item==="string"&&/^[a-zA-Z0-9_-]{1,200}$/u.test(item)))return null;return {caseId:context.caseId as string,shopId:context.shopId as string,href:`/workspaces/${encodeURIComponent(workspaceId)}/customer-cases/${encodeURIComponent(context.caseId as string)}`};}
