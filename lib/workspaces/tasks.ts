import "server-only";

import { assertSocialTaskAccess, socialTaskAssignees, visibleSocialTaskIds } from "@/lib/social-posts/access";
import { assertPaidCampaignTaskAccess, paidCampaignTaskAssignees, visiblePaidCampaignTaskIds } from "@/lib/paid-campaigns/access";
import { assertStorefrontTaskAccess, storefrontTaskAssignees, visibleStorefrontTaskIds } from "@/lib/storefront-pilot/tasks";
import { assertEbayPilotTaskAccess, ebayPilotTaskAssignees, visibleEbayPilotTaskIds } from "@/lib/ebay-pilot/tasks";
import { visibleCustomerCaseTaskIds } from "@/lib/customer-cases/tasks";
import { activeServiceCover, assertCoverTaskScope } from "@/lib/service-workload/cover-access";
import { casePeople } from "@/lib/customer-cases/data";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { assertWorkspacePermission, WorkspaceAccessError, withWorkspaceAccess, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import {
  STOREFRONT_PILOT_TASK_KIND, readStorefrontPilotWorkContext, EBAY_PILOT_TASK_KIND, readEbayPilotWorkContext, SERVICE_QUALITY_TASK_KIND, readServiceQualityWorkContext, PAID_CAMPAIGN_TASK_KIND, readPaidCampaignWorkContext, SOCIAL_COMMENT_TASK_KIND, readSocialPostWorkContext, CHECKLIST_ITEMS, CATALOGUE_IMPACT_TASK_KIND, readCatalogueImpactWorkContext, CUSTOMER_CASE_TASK_KIND, readCustomerCaseWorkContext, LAUNCH_TASK_KIND, ORDER_HOLD_TASK_KIND, OWNER_ONLY_TASK_KINDS, isOwnerOnlyTaskKind, readOrderHoldWorkContext, TASK_STATUSES, TaskPolicyError, isTaskOverdue, parseTaskFilters, readLaunchWorkContext, validateTaskDate,
  type LaunchWorkContext, type OrderHoldWorkContext, type TaskStatus,
} from "@/lib/workspaces/task-policy";
import { PRIVATE_APPROVAL_SUBJECTS, type ApprovalStatus } from "@/lib/workspaces/approval-policy";

const personSelect = { id: true, name: true } as const;
const taskSelect = {
  id: true, workspaceId: true, listingId: true, creatorId: true, assigneeId: true,
  checklistSourceId: true, kind: true, title: true, expectedEvidence: true, evidenceRequired: true,
  dueDate: true, status: true, nextAction: true, version: true, createdAt: true, updatedAt: true,
  creator: { select: personSelect }, assignee: { select: personSelect },
  listing: { select: { id: true, title: true, status: true } },
  approvalRequest: { select: { id: true, status: true, titleVersion: true, subjectKind: true, supplierSample: { select: { id: true, optionId: true, option: { select: { name: true } } } } } },
  briefIssue: { select: { briefId: true, brief: { select: { title: true } } } },
  brandGuideReview: { select: { guideVersionId: true, guideVersion: { select: { number: true, title: true } } } },
  completions: {
    select: { id: true, evidence: true, actorId: true, actorName: true, createdAt: true },
    orderBy: [{ taskVersion: "asc" }, { id: "asc" }],
  },
  events: {
    select: { id: true, event: true, actorId: true, actorName: true, details: true, createdAt: true },
    orderBy: [{ sequence: "asc" }, { id: "asc" }],
  },
} as const satisfies Prisma.WorkspaceTaskSelect;

type StoredTask = Prisma.WorkspaceTaskGetPayload<{ select: typeof taskSelect }>;
export type TaskRecord = Omit<StoredTask, "dueDate" | "status" | "listing" | "kind" | "approvalRequest"> & {
  dueDate: string | null;
  status: TaskStatus;
  assigneeEligible: boolean;
  needsReassignment: boolean;
  listing: StoredTask["listing"] | null;
  kind: "checklist" | "approval" | "launch_checklist" | "order_hold" | "customer_case" | "catalogue_impact" | "social_comment" | "paid_review" | "service_quality" | "ebay_pilot" | "storefront_pilot";
  storefrontPilot: ReturnType<typeof readStorefrontPilotWorkContext>;
  ebayPilot: ReturnType<typeof readEbayPilotWorkContext>;
  paidCampaign: ReturnType<typeof readPaidCampaignWorkContext>;
  serviceQuality: ReturnType<typeof readServiceQualityWorkContext>;
  socialPost: ReturnType<typeof readSocialPostWorkContext>;
  catalogueImpact?: ReturnType<typeof readCatalogueImpactWorkContext>;
  customerCase:ReturnType<typeof readCustomerCaseWorkContext>;
  launchChecklist: LaunchWorkContext | null;
  orderHold: OrderHoldWorkContext | null;
  approvalRequest: (NonNullable<StoredTask["approvalRequest"]> & { status: ApprovalStatus }) | null;
};
type TaskEventName = "created" | "updated" | "assigned" | "status_changed" | "completed" | "reopened";

function inputFields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
    throw new WorkspaceAccessError(400, "Provide valid task details.");
  }
  if (Object.keys(input).some((field) => !allowed.includes(field))) {
    throw new WorkspaceAccessError(400, "The request contains a field that cannot be changed.");
  }
  return input as Record<string, unknown>;
}

function text(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new WorkspaceAccessError(400, `${label} must contain between 1 and ${max} characters.`);
  }
  return value.trim();
}

function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new WorkspaceAccessError(400, "Choose whether completion evidence is required.");
  return value;
}

function dueDate(value: unknown): Date | null {
  if (value === null) return null;
  try { return new Date(`${validateTaskDate(value)}T00:00:00.000Z`); }
  catch (error) {
    if (error instanceof TaskPolicyError) throw new WorkspaceAccessError(400, error.message);
    throw error;
  }
}

function calendarDate(date: Date | null): string | null { return date?.toISOString().slice(0, 10) ?? null; }

function nextAction(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || value.trim().length > 2000) throw new WorkspaceAccessError(400, "Next action must be text of up to 2000 characters.");
  return value.trim() || null;
}

function version(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) {
    throw new WorkspaceAccessError(400, "Provide the task version shown in your form.");
  }
  return value;
}

function currentVersion(task: StoredTask, value: unknown) {
  if (version(value) !== task.version) {
    throw new WorkspaceAccessError(409, "This task changed after you opened it. Refresh before saving again.");
  }
}

function requireNextAction(status: string, value: string | null) {
  if ((status === "waiting_on_client" || status === "blocked") && !value?.trim()) {
    throw new WorkspaceAccessError(400, "Record the next action or question before waiting on a client or marking a task blocked.");
  }
}

async function eligibleAssignees(transaction: Prisma.TransactionClient, access: WorkspaceAccess) {
  return transaction.user.findMany({
    where: {
      emailVerified: true, banned: false,
      OR: [
        { id: access.ownerId, role: "seller" },
        { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "operator" } } },
      ],
    }, select: personSelect, orderBy: [{ name: "asc" }, { id: "asc" }],
  });
}

async function validAssignee(transaction: Prisma.TransactionClient, access: WorkspaceAccess, value: unknown): Promise<string | null> {
  if (value === null) return null;
  if (typeof value !== "string" || !value || value.length > 200 || !(await eligibleAssignees(transaction, access)).some((person) => person.id === value)) {
    throw new WorkspaceAccessError(400, "Assign the task to the workspace owner or a current verified Operator, or leave it unassigned.");
  }
  return value;
}

async function storedTask(transaction: Prisma.TransactionClient, workspaceId: string, id: string, access?: WorkspaceAccess, actor?: WorkspaceActor, at = new Date()): Promise<StoredTask> {
  if (typeof id !== "string" || !id || id.length > 200) throw new WorkspaceAccessError(404, "Task not found.");
  if (access?.role === "cover") {
    if (!actor) throw new WorkspaceAccessError(403, "A current cover identity is required.");
    await assertCoverTaskScope(transaction, access, actor, id, at);
    const covered = await transaction.workspaceTask.findFirst({
      where: { id, workspaceId, kind: { in: ["checklist", SERVICE_QUALITY_TASK_KIND] }, approvalRequest: null, briefIssue: null, brandGuideReview: null },
      select: { ...taskSelect, listing: false, approvalRequest: false, briefIssue: false, brandGuideReview: false },
    });
    if (!covered) throw new WorkspaceAccessError(404, "Covered task not found.");
    let qualityContext: ReturnType<typeof readServiceQualityWorkContext> = null;
    if (covered.kind === SERVICE_QUALITY_TASK_KIND) {
      const scope = await activeServiceCover(transaction, actor.id, workspaceId, at);
      const review = await transaction.serviceQualityReview.findFirst({ where: { workspaceId, followUpTaskId: id, procedureVersionId: { in: scope?.procedureVersionIds ?? [] } }, select: { id: true, engagementId: true, procedureVersionId: true } });
      if (!review) throw new WorkspaceAccessError(403, "This quality follow-up also requires its exact procedure version in your current cover.");
      qualityContext = readServiceQualityWorkContext({ engagementId: review.engagementId, reviewId: review.id, procedureVersionId: review.procedureVersionId });
    }
    // Exact work permission does not expose its draft, brief, approval or
    // related private workflow, even through event payloads or record IDs.
    return { ...covered, listingId: null, listing: null, approvalRequest: null, briefIssue: null, brandGuideReview: null, events: covered.events.map(event => ({ ...event, details: qualityContext && event.event === "created" ? { serviceQualityContext: qualityContext } : {} })) };
  }
  const task = await transaction.workspaceTask.findFirst({ where: { id, workspaceId }, select: taskSelect });
  if (!task) throw new WorkspaceAccessError(404, "Task not found.");
  return task;
}

function taskRecord(task: StoredTask, eligibleIds: ReadonlySet<string>): TaskRecord {
  const assigneeEligible = task.assigneeId !== null && eligibleIds.has(task.assigneeId);
  return {
    ...task, status: task.status as TaskStatus, dueDate: calendarDate(task.dueDate), assigneeEligible,
    listing: task.listing?.status === "draft" ? task.listing : null,
    kind: task.kind as TaskRecord["kind"],
    paidCampaign: task.kind === PAID_CAMPAIGN_TASK_KIND ? task.events.map(event => readPaidCampaignWorkContext((event.details as Record<string, unknown> | null)?.paidCampaignContext, task.workspaceId)).find(context => context !== null) ?? null : null,
    ebayPilot: task.kind === EBAY_PILOT_TASK_KIND ? task.events.map(event => readEbayPilotWorkContext((event.details as Record<string, unknown> | null)?.ebayPilotContext, task.workspaceId)).find(context => context !== null) ?? null : null,
    storefrontPilot: task.kind === STOREFRONT_PILOT_TASK_KIND ? task.events.map(event => readStorefrontPilotWorkContext((event.details as Record<string, unknown> | null)?.storefrontPilotContext, task.workspaceId)).find(context => context !== null) ?? null : null,
    serviceQuality: task.kind === SERVICE_QUALITY_TASK_KIND ? task.events.map(event => readServiceQualityWorkContext((event.details as Record<string, unknown> | null)?.serviceQualityContext)).find(context => context !== null) ?? null : null,
    socialPost: task.kind === SOCIAL_COMMENT_TASK_KIND ? task.events.map((event) => readSocialPostWorkContext((event.details as Record<string, unknown> | null)?.socialPostContext, task.workspaceId)).find((context) => context !== null) ?? null : null,
    catalogueImpact: task.kind === CATALOGUE_IMPACT_TASK_KIND ? task.events.map((event) => readCatalogueImpactWorkContext((event.details as Record<string, unknown> | null)?.catalogueImpactContext, task.workspaceId)).find((context) => context !== null) ?? null : null,
    customerCase: task.kind===CUSTOMER_CASE_TASK_KIND?task.events.map((event)=>readCustomerCaseWorkContext((event.details as Record<string,unknown>|null)?.caseContext,task.workspaceId)).find((context)=>context!==null)??null:null,
    orderHold: task.kind === ORDER_HOLD_TASK_KIND ? task.events.map((event) => readOrderHoldWorkContext((event.details as Record<string, unknown> | null)?.orderHoldContext, task.workspaceId)).find((context) => context !== null) ?? null : null,
    launchChecklist: task.kind === LAUNCH_TASK_KIND ? task.events.map((event) => readLaunchWorkContext((event.details as Record<string, unknown> | null)?.launchContext, task.workspaceId)).find((context) => context !== null) ?? null : null,
    approvalRequest: task.approvalRequest ? { ...task.approvalRequest, status: task.approvalRequest.status as ApprovalStatus } : null,
    needsReassignment: task.status !== "completed" && task.assigneeId !== null && !assigneeEligible,
  };
}

function assertChecklistTask(task: StoredTask) {
  if (isOwnerOnlyTaskKind(task.kind) || task.approvalRequest && (PRIVATE_APPROVAL_SUBJECTS as readonly string[]).includes(task.approvalRequest.subjectKind)) throw new WorkspaceAccessError(403, "Use the linked private record to change this work item. Ordinary task completion cannot clear an order hold, resolve a launch defect, authorise spending or approve readiness.");
  if (task.kind === "approval") {
    throw new WorkspaceAccessError(403, "Use the approval request to record a decision or resolve this task.");
  }
}

async function recordFor(transaction: Prisma.TransactionClient, access: WorkspaceAccess, task: StoredTask, actor?:WorkspaceActor, at=new Date()): Promise<TaskRecord> {
  if (task.kind === EBAY_PILOT_TASK_KIND) {
    if (!actor) throw new WorkspaceAccessError(404, "Task not found.");
    await assertEbayPilotTaskAccess(transaction, access.id, actor, task.id);
    return taskRecord(task, new Set((await ebayPilotTaskAssignees(transaction, access.id, task.id)).map(person => person.id)));
  }
  if (task.kind === STOREFRONT_PILOT_TASK_KIND) {
    if (!actor) throw new WorkspaceAccessError(404, "Task not found.");
    await assertStorefrontTaskAccess(transaction, access.id, actor, task.id);
    return taskRecord(task, new Set((await storefrontTaskAssignees(transaction, access.id, task.id)).map(person => person.id)));
  }
  if (access.role === "cover") {
    if (!actor || !["checklist", SERVICE_QUALITY_TASK_KIND].includes(task.kind)) throw new WorkspaceAccessError(403, "This cover permits only the selected checklist work.");
    await assertCoverTaskScope(transaction, access, actor, task.id, at);
    return taskRecord(task, new Set((await eligibleAssignees(transaction, access)).map(person => person.id)));
  }
  if (task.kind === PAID_CAMPAIGN_TASK_KIND) {
    if (!actor) throw new WorkspaceAccessError(404, "Task not found.");
    await assertPaidCampaignTaskAccess(transaction, access.id, actor, task.id, at);
    return taskRecord(task, new Set((await paidCampaignTaskAssignees(transaction, access.id, task.id, at)).map(person => person.id)));
  }
  if (task.kind === SOCIAL_COMMENT_TASK_KIND) {
    if (!actor) throw new WorkspaceAccessError(404, "Task not found.");
    await assertSocialTaskAccess(transaction, access.id, actor, task.id, at);
    return taskRecord(task, new Set((await socialTaskAssignees(transaction, access.id, task.id, at)).map((person) => person.id)));
  }
  if(task.kind===CUSTOMER_CASE_TASK_KIND){if(access.role!=="owner"&&(!actor||!(await visibleCustomerCaseTaskIds(transaction,access.id,actor,at)).includes(task.id)))throw new WorkspaceAccessError(404,"Task not found.");const context=task.events.map((event)=>readCustomerCaseWorkContext((event.details as Record<string,unknown>|null)?.caseContext,access.id)).find(Boolean);return taskRecord(task,new Set(context?(await casePeople(transaction,access.id,context.shopId,at)).map((person)=>person.id):[]));}
  if (access.role !== "owner" && (isOwnerOnlyTaskKind(task.kind) || task.approvalRequest && (PRIVATE_APPROVAL_SUBJECTS as readonly string[]).includes(task.approvalRequest.subjectKind))) throw new WorkspaceAccessError(404, "Task not found.");
  const eligible = await eligibleAssignees(transaction, access);
  return taskRecord(task, new Set(eligible.map((person) => person.id)));
}

async function actorSnapshot(transaction: Prisma.TransactionClient, actor: WorkspaceActor) {
  return transaction.user.findUniqueOrThrow({ where: { id: actor.id }, select: personSelect });
}

async function appendEvent(
  transaction: Prisma.TransactionClient, taskId: string, actor: { id: string; name: string },
  event: TaskEventName, details: Prisma.InputJsonObject, createdAt: Date,
) {
  await transaction.workspaceTaskEvent.create({ data: { taskId, actorId: actor.id, actorName: actor.name, event, details, createdAt } });
}

function orderTasks(a: TaskRecord, b: TaskRecord): number {
  const completed = Number(a.status === "completed") - Number(b.status === "completed");
  if (completed) return completed;
  const date = (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99");
  if (date) return date;
  const status = TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status);
  return status || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
}

// Server-only composition for a caller already holding this workspace's lock
// and fresh access. Reuse the normal PP-004 validation and audit path without
// nesting an interactive transaction on the same workspace.
export async function createWorkspaceTaskInTransaction(
  transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, input: unknown,
  config: { now?: () => Date; initialNextAction?: string; initialStatus?: string } = {},
): Promise<TaskRecord> {
  if (access.role === "cover") throw new WorkspaceAccessError(403, "Timed cover cannot create work or extend its selected scope.");
  assertWorkspacePermission(access, "tasks:manage");
  const workspaceId = access.id;
  const fields = inputFields(input, ["checklistSourceId", "title", "expectedEvidence", "evidenceRequired", "dueDate", "assigneeId", "listingId"]);
  const source = CHECKLIST_ITEMS.find((item) => item.id === fields.checklistSourceId);
  if (!source) throw new WorkspaceAccessError(400, "Choose one of the available checklist items.");
  const listingId = text(fields.listingId, "Draft listing", 200);
  const listing = await transaction.listing.findFirst({ where: { id: listingId, workspaceId, status: "draft" }, select: { id: true } });
  if (!listing) throw new WorkspaceAccessError(404, "Draft not found in this workspace.");
  const assigneeId = await validAssignee(transaction, access, fields.assigneeId ?? null);
  const at = config.now ? config.now() : new Date();
  if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server date is required.");
  const person = await actorSnapshot(transaction, actor);
  const initialNextAction = config.initialNextAction === undefined ? undefined : text(config.initialNextAction, "Next action", 2000);
  const initialStatus = config.initialStatus ?? "open";
  if (!(TASK_STATUSES as readonly string[]).includes(initialStatus) || initialStatus === "completed") {
    throw new WorkspaceAccessError(400, "Choose a valid unfinished initial task status.");
  }
  requireNextAction(initialStatus, initialNextAction ?? null);
  const task = await transaction.workspaceTask.create({
    data: {
      workspaceId, listingId, creatorId: person.id, assigneeId, checklistSourceId: source.id,
      title: text(fields.title === undefined ? source.taskTitle : fields.title, "Task title", 200),
      expectedEvidence: text(fields.expectedEvidence === undefined ? source.expectedEvidence : fields.expectedEvidence, "Expected evidence", 2000),
      evidenceRequired: boolean(fields.evidenceRequired), dueDate: dueDate(fields.dueDate === undefined ? null : fields.dueDate),
      status: initialStatus, nextAction: initialNextAction, version: 1, createdAt: at, updatedAt: at,
    }, select: { id: true },
  });
  await appendEvent(transaction, task.id, person, "created", { checklistSourceId: source.id, listingId, assigneeId, status: initialStatus, ...(initialNextAction === undefined ? {} : { nextAction: initialNextAction }) }, at);
  if (assigneeId) await appendEvent(transaction, task.id, person, "assigned", { from: null, to: assigneeId }, at);
  return recordFor(transaction, access, await storedTask(transaction, workspaceId, task.id));
}

// Compose a queue only after the caller has locked and rechecked this workspace.
// The cross-client desk and merchant queue share the same record visibility.
export async function listWorkspaceTasksInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, at: Date): Promise<TaskRecord[]> {
  assertWorkspacePermission(access, "tasks:read");
  if (access.role === "cover") {
    const current = await activeServiceCover(transaction, actor.id, access.id, at);
    if (!current) throw new WorkspaceAccessError(403, "This timed cover has expired or been revoked.");
    const tasks: TaskRecord[] = [];
    for (const id of current.taskIds) {
      try { tasks.push(await recordFor(transaction, access, await storedTask(transaction, access.id, id, access, actor, at), actor, at)); }
      catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 404) throw error; }
    }
    return tasks;
  }
  const workspaceId = access.id, eligible = new Set((await eligibleAssignees(transaction, access)).map((person) => person.id));
  const caseTaskIds = access.role === "operator" ? await visibleCustomerCaseTaskIds(transaction, workspaceId, actor, at) : [];
  const socialTaskIds = access.role === "operator" ? await visibleSocialTaskIds(transaction, workspaceId, actor, at) : [];
  const paidTaskIds = access.role === "operator" ? await visiblePaidCampaignTaskIds(transaction, workspaceId, actor, at) : [];
  const ebayTaskIds = access.role === "operator" ? await visibleEbayPilotTaskIds(transaction, workspaceId, actor) : [];
  const storefrontTaskIds = access.role === "operator" ? await visibleStorefrontTaskIds(transaction, workspaceId, actor) : [];
  const rows = await transaction.workspaceTask.findMany({ where: { workspaceId, ...(access.role === "owner" ? {} : { OR: [{ kind: { notIn: [...OWNER_ONLY_TASK_KINDS, SOCIAL_COMMENT_TASK_KIND, PAID_CAMPAIGN_TASK_KIND, EBAY_PILOT_TASK_KIND, STOREFRONT_PILOT_TASK_KIND] }, OR: [{ approvalRequest: null }, { approvalRequest: { subjectKind: { notIn: [...PRIVATE_APPROVAL_SUBJECTS] } } }] }, { kind: CUSTOMER_CASE_TASK_KIND, id: { in: caseTaskIds } }, { kind: SOCIAL_COMMENT_TASK_KIND, id: { in: socialTaskIds } }, { kind: PAID_CAMPAIGN_TASK_KIND, id: { in: paidTaskIds } }, { kind: EBAY_PILOT_TASK_KIND, id: { in: ebayTaskIds } }, { kind: STOREFRONT_PILOT_TASK_KIND, id: { in: storefrontTaskIds } }] }) }, select: taskSelect });
  const tasks: TaskRecord[] = [];
  for (const task of rows) tasks.push((task.kind === CUSTOMER_CASE_TASK_KIND || task.kind === SOCIAL_COMMENT_TASK_KIND || task.kind === PAID_CAMPAIGN_TASK_KIND || task.kind === EBAY_PILOT_TASK_KIND || task.kind === STOREFRONT_PILOT_TASK_KIND) ? await recordFor(transaction, access, task, actor, at) : taskRecord(task, eligible));
  return tasks;
}

export async function assertWorkspaceTaskReadInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, taskId: string, at: Date) {
  assertWorkspacePermission(access, "tasks:read");
  return recordFor(transaction, access, await storedTask(transaction, access.id, taskId, access, actor, at), actor, at);
}

export function createTaskRepository(database: PrismaClient, config: { now?: () => Date } = {}) {
  const clock = config.now ?? (() => new Date());
  function now() {
    const at = new Date(clock().getTime());
    if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server date is required.");
    return at;
  }
  const scoped = <T>(actor: WorkspaceActor, workspaceId: string, permission: "tasks:read" | "tasks:manage", callback: (transaction: Prisma.TransactionClient, access: WorkspaceAccess) => Promise<T>) => withWorkspaceAccess(database, actor, workspaceId, permission, callback, { now });

  return {
    options(actor: WorkspaceActor, workspaceId: string, taskId?: string) {
      return scoped(actor, workspaceId, "tasks:read", async (transaction, access) => {
        let assignees = await eligibleAssignees(transaction, access);
        if (taskId) { const task = await storedTask(transaction, workspaceId, taskId, access, actor, now()); if (task.kind === EBAY_PILOT_TASK_KIND) { await assertEbayPilotTaskAccess(transaction, workspaceId, actor, task.id); assignees = await ebayPilotTaskAssignees(transaction, workspaceId, task.id); } if (task.kind === STOREFRONT_PILOT_TASK_KIND) { await assertStorefrontTaskAccess(transaction, workspaceId, actor, task.id); assignees = await storefrontTaskAssignees(transaction, workspaceId, task.id); } if (task.kind === SOCIAL_COMMENT_TASK_KIND) { await assertSocialTaskAccess(transaction, workspaceId, actor, task.id, now()); assignees = await socialTaskAssignees(transaction, workspaceId, task.id, now()); } if (task.kind === PAID_CAMPAIGN_TASK_KIND) { await assertPaidCampaignTaskAccess(transaction, workspaceId, actor, task.id, now()); assignees = await paidCampaignTaskAssignees(transaction, workspaceId, task.id, now()); } }
        const drafts = access.role === "cover" ? [] : await transaction.listing.findMany({ where: { workspaceId, status: "draft" }, select: { id: true, title: true }, orderBy: [{ title: "asc" }, { id: "asc" }] });
        return { access, assignees, drafts };
      });
    },

    list(actor: WorkspaceActor, workspaceId: string, input?: unknown) {
      return scoped(actor, workspaceId, "tasks:read", async (transaction, access) => {
        let filters;
        try { filters = parseTaskFilters(input); }
        catch (error) {
          if (error instanceof TaskPolicyError) throw new WorkspaceAccessError(400, error.message);
          throw error;
        }
        const all = await listWorkspaceTasksInTransaction(transaction, access, actor, now());
        const today = now();
        const tasks = all.filter((task) => {
          if (filters.view === "mine" && task.assigneeId !== actor.id) return false;
          if (filters.view === "unassigned" && (task.status === "completed" || task.assigneeEligible)) return false;
          if (filters.view === "overdue" && !isTaskOverdue(task, today)) return false;
          if (filters.view === "waiting" && task.status !== "waiting_on_client") return false;
          if (filters.assignee && task.assigneeId !== filters.assignee) return false;
          if (filters.status && task.status !== filters.status) return false;
          if (filters.dueFrom && (task.dueDate === null || task.dueDate < filters.dueFrom)) return false;
          if (filters.dueTo && (task.dueDate === null || task.dueDate > filters.dueTo)) return false;
          return true;
        }).sort(orderTasks);
        // No hidden cap: counts and rows describe the same authorised workspace.
        return { tasks, totalCount: all.length, filteredCount: tasks.length };
      });
    },

    get(actor: WorkspaceActor, workspaceId: string, id: string): Promise<TaskRecord> {
      return scoped(actor, workspaceId, "tasks:read", async (transaction, access) => recordFor(transaction, access, await storedTask(transaction, workspaceId, id, access, actor, now()),actor,now()));
    },

    create(actor: WorkspaceActor, workspaceId: string, input: unknown): Promise<TaskRecord> {
      return scoped(actor, workspaceId, "tasks:manage", (transaction, access) => createWorkspaceTaskInTransaction(transaction, access, actor, input, { now }));
    },

    update(actor: WorkspaceActor, workspaceId: string, id: string, input: unknown): Promise<TaskRecord> {
      return scoped(actor, workspaceId, "tasks:manage", async (transaction, access) => {
        const fields = inputFields(input, ["version", "title", "expectedEvidence", "evidenceRequired", "dueDate", "assigneeId", "status", "nextAction"]);
        const task = await storedTask(transaction, workspaceId, id, access, actor, now());
        if (access.role === "cover" && Object.keys(fields).some(field => !["version", "status", "nextAction"].includes(field))) throw new WorkspaceAccessError(403, "Timed cover may record progress and the next action; ownership, due dates and the work definition remain with the merchant.");
        if (task.kind === SOCIAL_COMMENT_TASK_KIND) await assertSocialTaskAccess(transaction, workspaceId, actor, id, now());
        if (task.kind === PAID_CAMPAIGN_TASK_KIND) await assertPaidCampaignTaskAccess(transaction, workspaceId, actor, id, now());
        if (task.kind === EBAY_PILOT_TASK_KIND) await assertEbayPilotTaskAccess(transaction, workspaceId, actor, id);
        if (task.kind === STOREFRONT_PILOT_TASK_KIND) await assertStorefrontTaskAccess(transaction, workspaceId, actor, id);
        assertChecklistTask(task);
        currentVersion(task, fields.version);
        if (task.status === "completed") throw new WorkspaceAccessError(409, "Reopen this task before changing it.");
        if (!Object.keys(fields).some((field) => field !== "version")) throw new WorkspaceAccessError(400, "Provide at least one editable task field.");
        const patch: {
          title?: string; expectedEvidence?: string; evidenceRequired?: boolean; dueDate?: Date | null;
          assigneeId?: string | null; status?: string; nextAction?: string | null;
        } = {};
        if (Object.hasOwn(fields, "title")) patch.title = text(fields.title, "Task title", 200);
        if (Object.hasOwn(fields, "expectedEvidence")) patch.expectedEvidence = text(fields.expectedEvidence, "Expected evidence", 2000);
        if (Object.hasOwn(fields, "evidenceRequired")) patch.evidenceRequired = boolean(fields.evidenceRequired);
        if (Object.hasOwn(fields, "dueDate")) patch.dueDate = dueDate(fields.dueDate);
        if (Object.hasOwn(fields, "assigneeId")) {
          patch.assigneeId = await validAssignee(transaction, access, fields.assigneeId);
          if (task.kind === SOCIAL_COMMENT_TASK_KIND && patch.assigneeId && !(await socialTaskAssignees(transaction, workspaceId, id, now())).some((person) => person.id === patch.assigneeId)) throw new WorkspaceAccessError(400, "Assign this response to an owner or Operator authorised for the intended social account.");
          if (task.kind === EBAY_PILOT_TASK_KIND && patch.assigneeId && !(await ebayPilotTaskAssignees(transaction, workspaceId, id)).some(person => person.id === patch.assigneeId)) throw new WorkspaceAccessError(400, "Assign this reconciliation only to the merchant owner or currently responsible pilot Operator.");
          if (task.kind === STOREFRONT_PILOT_TASK_KIND && patch.assigneeId && !(await storefrontTaskAssignees(transaction, workspaceId, id)).some(person => person.id === patch.assigneeId)) throw new WorkspaceAccessError(400, "Assign this reconciliation only to the merchant owner or currently responsible pilot Operator.");
          if (task.kind === PAID_CAMPAIGN_TASK_KIND && patch.assigneeId && !(await paidCampaignTaskAssignees(transaction, workspaceId, id, now())).some(person => person.id === patch.assigneeId)) throw new WorkspaceAccessError(400, "Assign this review to the owner or a current Operator authorised for this exact paid campaign.");
        }
        if (Object.hasOwn(fields, "nextAction")) patch.nextAction = nextAction(fields.nextAction);
        if (Object.hasOwn(fields, "status")) {
          if (typeof fields.status !== "string" || fields.status === "completed" || !(TASK_STATUSES as readonly string[]).includes(fields.status)) {
            throw new WorkspaceAccessError(400, "Choose an outstanding task status. Complete tasks using the evidence form.");
          }
          patch.status = fields.status;
        }
        requireNextAction(patch.status ?? task.status, patch.nextAction === undefined ? task.nextAction : patch.nextAction);
        const at = now();
        const changed = await transaction.workspaceTask.updateMany({
          where: { id, workspaceId, version: task.version, status: { not: "completed" } },
          data: { ...patch, version: { increment: 1 }, updatedAt: at },
        });
        if (changed.count !== 1) throw new WorkspaceAccessError(409, "This task changed. Refresh before saving again.");
        const person = await actorSnapshot(transaction, actor);
        const changes: Prisma.InputJsonObject = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, {
          from: key === "dueDate" ? calendarDate(task.dueDate) : task[key as keyof typeof patch],
          to: value instanceof Date ? calendarDate(value) : value,
        }]));
        await appendEvent(transaction, id, person, "updated", { changes }, at);
        if (patch.assigneeId !== undefined && patch.assigneeId !== task.assigneeId) {
          await appendEvent(transaction, id, person, "assigned", { from: task.assigneeId, to: patch.assigneeId }, at);
        }
        if (patch.status !== undefined && patch.status !== task.status) {
          await appendEvent(transaction, id, person, "status_changed", { from: task.status, to: patch.status, nextAction: patch.nextAction === undefined ? task.nextAction : patch.nextAction }, at);
        }
        return recordFor(transaction, access, await storedTask(transaction, workspaceId, id, access, actor, now()),actor,now());
      });
    },

    complete(actor: WorkspaceActor, workspaceId: string, id: string, input: unknown): Promise<TaskRecord> {
      return scoped(actor, workspaceId, "tasks:manage", async (transaction, access) => {
        const fields = inputFields(input, ["version", "evidence"]);
        const task = await storedTask(transaction, workspaceId, id, access, actor, now());
        if (task.kind === SOCIAL_COMMENT_TASK_KIND) await assertSocialTaskAccess(transaction, workspaceId, actor, id, now());
        if (task.kind === PAID_CAMPAIGN_TASK_KIND) await assertPaidCampaignTaskAccess(transaction, workspaceId, actor, id, now());
        if (task.kind === EBAY_PILOT_TASK_KIND) await assertEbayPilotTaskAccess(transaction, workspaceId, actor, id);
        if (task.kind === STOREFRONT_PILOT_TASK_KIND) await assertStorefrontTaskAccess(transaction, workspaceId, actor, id);
        if (task.kind === STOREFRONT_PILOT_TASK_KIND) throw new WorkspaceAccessError(403, "Resolve the linked storefront check. Completing or reopening a task cannot accept a handover, authorise an external action or confirm a purchase.");
        if (task.kind === EBAY_PILOT_TASK_KIND) throw new WorkspaceAccessError(403, "Resolve the linked pilot source condition. Ordinary task completion or reopening cannot authorise channel writes, financial facts or rollout.");
        if (task.kind === PAID_CAMPAIGN_TASK_KIND) throw new WorkspaceAccessError(403, "Open the linked paid campaign and resolve its source review condition. Ordinary task completion cannot dismiss an unresolved spend or performance breach.");
        assertChecklistTask(task);
        // A second click observes the existing completion before checking a
        // stale version. It cannot replace evidence, attribution or timestamps.
        if (task.status === "completed") return recordFor(transaction, access, task, actor, now());
        currentVersion(task, fields.version);
        if (typeof fields.evidence !== "string" || fields.evidence.trim().length > 4000 || (task.evidenceRequired && !fields.evidence.trim())) {
          throw new WorkspaceAccessError(400, "Provide the required completion evidence, using up to 4000 characters.");
        }
        const at = now();
        const changed = await transaction.workspaceTask.updateMany({
          where: { id, workspaceId, version: task.version, status: { not: "completed" } },
          data: { status: "completed", nextAction: null, version: { increment: 1 }, updatedAt: at },
        });
        if (changed.count !== 1) throw new WorkspaceAccessError(409, "This task changed. Refresh before completing it.");
        const person = await actorSnapshot(transaction, actor);
        const completion = await transaction.workspaceTaskCompletion.create({ data: {
          taskId: id, taskVersion: task.version + 1, actorId: person.id, actorName: person.name, evidence: fields.evidence.trim(), createdAt: at,
        }, select: { id: true } });
        await appendEvent(transaction, id, person, "completed", { completionId: completion.id, from: task.status }, at);
        return recordFor(transaction, access, await storedTask(transaction, workspaceId, id, access, actor, now()),actor,now());
      });
    },

    reopen(actor: WorkspaceActor, workspaceId: string, id: string, input: unknown): Promise<TaskRecord> {
      return scoped(actor, workspaceId, "tasks:manage", async (transaction, access) => {
        const fields = inputFields(input, ["version"]);
        const task = await storedTask(transaction, workspaceId, id, access, actor, now());
        if (access.role === "cover") throw new WorkspaceAccessError(403, "The merchant retains responsibility for reopening completed work.");
        if (task.kind === SOCIAL_COMMENT_TASK_KIND) await assertSocialTaskAccess(transaction, workspaceId, actor, id, now());
        if (task.kind === PAID_CAMPAIGN_TASK_KIND) await assertPaidCampaignTaskAccess(transaction, workspaceId, actor, id, now());
        if (task.kind === EBAY_PILOT_TASK_KIND) await assertEbayPilotTaskAccess(transaction, workspaceId, actor, id);
        if (task.kind === STOREFRONT_PILOT_TASK_KIND) await assertStorefrontTaskAccess(transaction, workspaceId, actor, id);
        if (task.kind === STOREFRONT_PILOT_TASK_KIND) throw new WorkspaceAccessError(403, "Resolve the linked storefront check. Completing or reopening a task cannot accept a handover, authorise an external action or confirm a purchase.");
        if (task.kind === EBAY_PILOT_TASK_KIND) throw new WorkspaceAccessError(403, "Resolve the linked pilot source condition. Ordinary task completion or reopening cannot authorise channel writes, financial facts or rollout.");
        if (task.kind === PAID_CAMPAIGN_TASK_KIND) throw new WorkspaceAccessError(403, "Re-evaluate the linked paid campaign. A new source breach creates the next review occurrence; ordinary task reopening cannot change that source history.");
        assertChecklistTask(task);
        currentVersion(task, fields.version);
        if (task.status !== "completed") throw new WorkspaceAccessError(409, "Only completed tasks can be reopened.");
        const at = now();
        const changed = await transaction.workspaceTask.updateMany({
          where: { id, workspaceId, version: task.version, status: "completed" },
          data: { status: "open", nextAction: null, version: { increment: 1 }, updatedAt: at },
        });
        if (changed.count !== 1) throw new WorkspaceAccessError(409, "This task changed. Refresh before reopening it.");
        const person = await actorSnapshot(transaction, actor);
        await appendEvent(transaction, id, person, "reopened", { from: "completed", to: "open" }, at);
        return recordFor(transaction, access, await storedTask(transaction, workspaceId, id),actor,now());
      });
    },
  };
}
