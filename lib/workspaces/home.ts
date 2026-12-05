import "server-only";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError,
  type WorkspaceAccess, type WorkspaceActor,
} from "@/lib/workspaces/access";
import { visibleSocialTaskIds } from "@/lib/social-posts/access";
import { visibleStorefrontTaskIds } from "@/lib/storefront-pilot/tasks";
import { visibleEbayPilotTaskIds } from "@/lib/ebay-pilot/tasks";
import { visiblePaidCampaignTaskIds } from "@/lib/paid-campaigns/access";
import { visibleCustomerCaseTaskIds } from "@/lib/customer-cases/tasks";
import { STOREFRONT_PILOT_TASK_KIND, EBAY_PILOT_TASK_KIND, PAID_CAMPAIGN_TASK_KIND, SOCIAL_COMMENT_TASK_KIND, CUSTOMER_CASE_TASK_KIND, OWNER_ONLY_TASK_KINDS, isOwnerOnlyTaskKind, taskToday } from "@/lib/workspaces/task-policy";
import { LAUNCH_APPROVAL_SUBJECTS, PRIVATE_APPROVAL_SUBJECTS } from "@/lib/workspaces/approval-policy";

export type HomeAttention = {
  id: string; kind: "approval" | "task"; title: string; dueDate: string | null;
  status: string; href: string; overdue: boolean; approvalSubjectKind?: string;
};
export type HomeMilestone = { taskId: string; title: string; status: string; href: string; selectedAt: Date };
export type HomeCounts = {
  listings: number; drafts: number; approvals: number; tasks?: number; shops?: number; orders?: number; connections?: number;
};
export type HomeRecord = {
  access: WorkspaceAccess;
  permissions: { canCreateDraft: boolean; canManageShop: boolean; canManageMilestone: boolean; canViewWork: boolean };
  isEmpty: boolean; counts: HomeCounts;
  recentDrafts: { id: string; title: string; updatedAt: Date }[];
  shops: { id: string; name: string }[];
  attention: HomeAttention[]; attentionCount: number; milestone: HomeMilestone | null;
};
const previewLimit = { drafts: 6, shops: 5, attention: 8 } as const;
const milestoneSelect = {
  taskId: true, selectedAt: true, task: { select: { title: true, status: true, kind: true, approvalRequest: { select: { subjectKind: true } } } },
} as const satisfies Prisma.WorkspaceLaunchMilestoneSelect;
type StoredMilestone = Prisma.WorkspaceLaunchMilestoneGetPayload<{ select: typeof milestoneSelect }>;
type ApprovalPreview = { id: string; submitted_title: string; due_date: Date; subject_kind: string };

function milestoneRecord(workspaceId: string, selected: StoredMilestone | null): HomeMilestone | null {
  return selected ? {
    taskId: selected.taskId, title: selected.task.title, status: selected.task.status,
    href: `/workspaces/${encodeURIComponent(workspaceId)}/work/${encodeURIComponent(selected.taskId)}`, selectedAt: selected.selectedAt,
  } : null;
}

// This is the exact PP-005 decision boundary, expressed once for both COUNT
// and the bounded preview. Cross-row version/title comparisons stay in SQL.
function approvalPredicate(access: WorkspaceAccess, actor: WorkspaceActor, refundsAvailable = false, calendarAvailable = false, emailAvailable = false, paidAvailable = false): Prisma.Sql {
  return Prisma.sql`
    request.workspace_id = ${access.id}
    AND request.status = 'pending' AND request.approver_id = ${actor.id}
    AND (
      (request.subject_kind = 'title' AND listing.status = 'draft'
        AND listing.title_version = request.title_version AND listing.title = request.submitted_title)
      OR (request.subject_kind = 'personalisation' AND EXISTS (
        SELECT 1 FROM personalisation_revisions AS design
        JOIN personalisation_templates AS template ON template.id = design.template_id
          AND template.workspace_id = design.workspace_id
        WHERE design.id = request.personalisation_revision_id AND design.workspace_id = request.workspace_id
          AND template.listing_id = request.listing_id AND template.current_revision = design.number
      ))
      OR (request.subject_kind IN ('supplier_spend','supplier_quality') AND EXISTS (
        SELECT 1 FROM supplier_samples sample
        JOIN supplier_options option ON option.id = sample.option_id AND option.workspace_id = sample.workspace_id
        LEFT JOIN supplier_inspections inspection ON inspection.id = request.supplier_inspection_id
          AND inspection.sample_id = sample.id AND inspection.workspace_id = sample.workspace_id
        WHERE sample.id = request.supplier_sample_id AND sample.workspace_id = request.workspace_id
          AND option.withdrawn_at IS NULL AND (request.subject_kind = 'supplier_spend' OR inspection.number = sample.current_inspection)
      ))
      OR (request.subject_kind = 'pricing' AND EXISTS (
        SELECT 1 FROM pricing_revisions price
        JOIN pricing_profiles profile ON profile.id=price.profile_id AND profile.workspace_id=price.workspace_id
        JOIN product_variants variant ON variant.id=profile.variant_id AND variant.workspace_id=profile.workspace_id
        WHERE price.id=request.pricing_revision_id AND price.workspace_id=request.workspace_id
          AND price.number=profile.current_revision AND variant.status<>'archived'
      ))
      ${calendarAvailable ? Prisma.sql`OR (request.subject_kind = 'campaign_entry' AND EXISTS (
        SELECT 1 FROM marketing_entry_revisions creative
        JOIN marketing_entries entry ON entry.id=creative.entry_id AND entry.workspace_id=creative.workspace_id
        WHERE creative.approval_request_id=request.id AND creative.workspace_id=request.workspace_id
          AND creative.number=entry.current_revision
      ))` : Prisma.empty}
      ${paidAvailable ? Prisma.sql`OR (request.subject_kind = 'paid_campaign' AND EXISTS (
        SELECT 1 FROM paid_campaign_revisions paid_revision JOIN paid_campaigns paid_campaign ON paid_campaign.id=paid_revision.campaign_id AND paid_campaign.workspace_id=paid_revision.workspace_id
        WHERE paid_revision.approval_request_id=request.id AND paid_revision.workspace_id=request.workspace_id AND paid_revision.number=paid_campaign.current_revision
      ))` : Prisma.empty}
      ${emailAvailable ? Prisma.sql`OR (request.subject_kind = 'marketing_email' AND EXISTS (
        SELECT 1 FROM marketing_email_revisions email_revision
        JOIN marketing_email_campaigns email_campaign ON email_campaign.id=email_revision.campaign_id AND email_campaign.workspace_id=email_revision.workspace_id
        WHERE email_revision.approval_request_id=request.id AND email_revision.workspace_id=request.workspace_id AND email_revision.number=email_campaign.current_revision
      ))` : Prisma.empty}
      ${refundsAvailable ? Prisma.sql`OR (request.subject_kind = 'order_refund' AND EXISTS (
        SELECT 1 FROM order_refund_revisions financial
        JOIN order_refunds refund ON refund.id=financial.refund_id AND refund.workspace_id=financial.workspace_id
        WHERE financial.approval_request_id=request.id AND financial.workspace_id=request.workspace_id
          AND financial.number=refund.current_revision
          AND NOT EXISTS (SELECT 1 FROM order_refund_executions execution WHERE execution.revision_id=financial.id)
      ))` : Prisma.empty}
    )
    AND (${access.role === "owner"} OR (
      ${access.role === "reviewer"} AND request.authorized_by_id = ${access.ownerId}
      AND request.authorized_at IS NOT NULL
    ))
  `;
}

function assignedTaskWhere(workspaceId: string, actor: WorkspaceActor, owner: boolean,caseTaskIds:string[]=[],socialTaskIds:string[]=[],paidTaskIds:string[]=[],ebayTaskIds:string[]=[],storefrontTaskIds:string[]=[]): Prisma.WorkspaceTaskWhereInput {
  return {
    workspaceId, assigneeId: actor.id, status: { not: "completed" },
    ...(!owner ? {AND:[{OR:[{kind:{notIn:[...OWNER_ONLY_TASK_KINDS,SOCIAL_COMMENT_TASK_KIND,PAID_CAMPAIGN_TASK_KIND,EBAY_PILOT_TASK_KIND,STOREFRONT_PILOT_TASK_KIND]},OR:[{approvalRequest:null},{approvalRequest:{subjectKind:{notIn:[...PRIVATE_APPROVAL_SUBJECTS]}}}]},{kind:CUSTOMER_CASE_TASK_KIND,id:{in:caseTaskIds}},{kind:SOCIAL_COMMENT_TASK_KIND,id:{in:socialTaskIds}},{kind:PAID_CAMPAIGN_TASK_KIND,id:{in:paidTaskIds}},{kind:EBAY_PILOT_TASK_KIND,id:{in:ebayTaskIds}},{kind:STOREFRONT_PILOT_TASK_KIND,id:{in:storefrontTaskIds}}]}]} : {}),
    OR: [
      { kind: "checklist" },
      {kind:CUSTOMER_CASE_TASK_KIND,id:{in:caseTaskIds}},
      {kind:SOCIAL_COMMENT_TASK_KIND,...(!owner?{id:{in:socialTaskIds}}:{})},
      {kind:PAID_CAMPAIGN_TASK_KIND,...(!owner?{id:{in:paidTaskIds}}:{})},
      {kind:EBAY_PILOT_TASK_KIND,...(!owner?{id:{in:ebayTaskIds}}:{})},
      {kind:STOREFRONT_PILOT_TASK_KIND,...(!owner?{id:{in:storefrontTaskIds}}:{})},
      ...(owner ? [{ kind: { in: [...OWNER_ONLY_TASK_KINDS] } }] : []),
      // A pending review assigned to someone else still leaves the assignee a
      // custodial action: inspect the request or manage its named approver.
      // The named actor receives the approval row instead of a duplicate task.
      { kind: "approval", approvalRequest: { is: { status: "pending", approverId: { not: actor.id } } } },
      // A requested-change task is actionable correction work for its assignee.
      { kind: "approval", approvalRequest: { is: { status: "changes_requested" } } },
    ],
  };
}

function attentionOrder(a: HomeAttention, b: HomeAttention): number {
  return (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99")
    || Number(a.kind === "task") - Number(b.kind === "task") || a.id.localeCompare(b.id);
}

export function createHomeRepository(database: PrismaClient, config: { now?: () => Date } = {}) {
  const clock = config.now ?? (() => new Date());
  function now() {
    const date = new Date(clock().getTime());
    if (!Number.isFinite(date.getTime())) throw new WorkspaceAccessError(400, "A valid server date is required.");
    return date;
  }
  return {
    get(actor: WorkspaceActor, workspaceId: string): Promise<HomeRecord> {
      return withWorkspaceAccess(database, actor, workspaceId, "read", async (transaction, access) => {
        const owner = access.role === "owner";
        const work = owner || access.role === "operator";
        const refundTables = await transaction.$queryRaw<{available:boolean;calendar_available:boolean;email_available:boolean;paid_available:boolean}[]>`SELECT to_regclass('public.order_refund_revisions') IS NOT NULL AS available, to_regclass('public.marketing_entry_revisions') IS NOT NULL AS calendar_available, to_regclass('public.marketing_email_revisions') IS NOT NULL AS email_available, to_regclass('public.paid_campaign_revisions') IS NOT NULL AS paid_available`;
        const predicate = approvalPredicate(access, actor, refundTables[0]?.available === true, refundTables[0]?.calendar_available === true, refundTables[0]?.email_available === true, refundTables[0]?.paid_available === true);
        const caseTaskIds=access.role==="operator"?await visibleCustomerCaseTaskIds(transaction,workspaceId,actor,now()):[];
        const socialTaskIds=access.role==="operator"?await visibleSocialTaskIds(transaction,workspaceId,actor,now()):[];
        const paidTaskIds=access.role==="operator"?await visiblePaidCampaignTaskIds(transaction,workspaceId,actor,now()):[];
        const ebayTaskIds=access.role==="operator"?await visibleEbayPilotTaskIds(transaction,workspaceId,actor):[];
        const storefrontTaskIds=access.role==="operator"?await visibleStorefrontTaskIds(transaction,workspaceId,actor):[];
        const taskWhere = assignedTaskWhere(workspaceId, actor, owner,caseTaskIds,socialTaskIds,paidTaskIds,ebayTaskIds,storefrontTaskIds);
        // An interactive transaction owns one pg client; issue its queries in
        // sequence rather than queueing parallel work on that same connection.
        const listings = await transaction.listing.count({ where: { workspaceId, ...(owner ? {} : { status: "draft" }) } });
        const drafts = await transaction.listing.count({ where: { workspaceId, status: "draft" } });
        const recentDrafts = await transaction.listing.findMany({ where: { workspaceId, status: "draft" }, select: { id: true, title: true, updatedAt: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: previewLimit.drafts });
        const approvalCounts = await transaction.$queryRaw<{ count: bigint }[]>(Prisma.sql`
          SELECT count(*) AS count FROM approval_requests AS request
          LEFT JOIN listings AS listing ON listing.id = request.listing_id AND listing.workspace_id = request.workspace_id
          WHERE ${predicate}
        `);
        const approvalRows = await transaction.$queryRaw<ApprovalPreview[]>(Prisma.sql`
          SELECT request.id, request.submitted_title, request.due_date, request.subject_kind FROM approval_requests AS request
          LEFT JOIN listings AS listing ON listing.id = request.listing_id AND listing.workspace_id = request.workspace_id
          WHERE ${predicate} ORDER BY request.due_date ASC, request.id ASC LIMIT ${previewLimit.attention}
        `);
        const approvalHistory = await transaction.approvalRequest.count({ where: { workspaceId, ...(!owner ? { subjectKind: { notIn: access.role === "reviewer" ? [...LAUNCH_APPROVAL_SUBJECTS] : [...PRIVATE_APPROVAL_SUBJECTS] } } : {}), ...(access.role === "reviewer" ? { approverId: actor.id, OR:[{subjectKind:{not:"order_refund"}},{authorizedById:access.ownerId,authorizedAt:{not:null}}] } : {}) } });
        const taskCount = work ? await transaction.workspaceTask.count({ where: { workspaceId, ...(!owner?{OR:[{kind:{notIn:[...OWNER_ONLY_TASK_KINDS,SOCIAL_COMMENT_TASK_KIND,PAID_CAMPAIGN_TASK_KIND,EBAY_PILOT_TASK_KIND,STOREFRONT_PILOT_TASK_KIND]},OR:[{approvalRequest:null},{approvalRequest:{subjectKind:{notIn:[...PRIVATE_APPROVAL_SUBJECTS]}}}]},{kind:CUSTOMER_CASE_TASK_KIND,id:{in:caseTaskIds}},{kind:SOCIAL_COMMENT_TASK_KIND,id:{in:socialTaskIds}},{kind:PAID_CAMPAIGN_TASK_KIND,id:{in:paidTaskIds}},{kind:EBAY_PILOT_TASK_KIND,id:{in:ebayTaskIds}},{kind:STOREFRONT_PILOT_TASK_KIND,id:{in:storefrontTaskIds}}]}:{}) } }) : undefined;
        const assignedTasks = work ? await transaction.workspaceTask.count({ where: taskWhere }) : 0;
        const taskRows = work ? await transaction.workspaceTask.findMany({ where: taskWhere, select: { id: true, title: true, status: true, dueDate: true, kind: true, approvalRequest: { select: { id: true, status: true } } }, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { id: "asc" }], take: previewLimit.attention }) : [];
        const shopCount = owner ? await transaction.shop.count({ where: { workspaceId } }) : undefined;
        const orderCount = owner ? await transaction.order.count({ where: { workspaceId, status: { not: "local_test" } } }) : undefined;
        const connectionCount = owner ? await transaction.marketplaceConnection.count({ where: { workspaceId } }) : undefined;
        const shops = owner ? await transaction.shop.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: previewLimit.shops }) : [];
        const selected = work ? await transaction.workspaceLaunchMilestone.findUnique({ where: { workspaceId }, select: milestoneSelect }) : null;
        const approvals = Number(approvalCounts[0]?.count ?? 0n);
        const today = taskToday(now());
        const attention: HomeAttention[] = [
          ...approvalRows.map((request): HomeAttention => {
            const dueDate = request.due_date.toISOString().slice(0, 10);
            return { id: request.id, kind: "approval", title: request.submitted_title, approvalSubjectKind: request.subject_kind, dueDate, status: "pending", overdue: dueDate < today, href: `/workspaces/${encodeURIComponent(workspaceId)}/approvals/${encodeURIComponent(request.id)}` };
          }),
          ...taskRows.map((task): HomeAttention => {
            const dueDate = task.dueDate?.toISOString().slice(0, 10) ?? null;
            const destination = task.kind === "approval" && task.approvalRequest?.status === "pending"
              ? `approvals/${encodeURIComponent(task.approvalRequest.id)}` : `work/${encodeURIComponent(task.id)}`;
            return { id: task.id, kind: "task", title: task.title, dueDate, status: task.status, overdue: dueDate !== null && dueDate < today, href: `/workspaces/${encodeURIComponent(workspaceId)}/${destination}` };
          }),
        ].sort(attentionOrder).slice(0, previewLimit.attention);
        return {
          access, permissions: { canCreateDraft: work, canManageShop: owner, canManageMilestone: owner, canViewWork: work },
          isEmpty: listings + (taskCount ?? 0) + approvalHistory + (shopCount ?? 0) + (orderCount ?? 0) + (connectionCount ?? 0) === 0,
          counts: {
            listings, drafts, approvals, ...(work ? { tasks: taskCount! } : {}),
            ...(owner ? { shops: shopCount!, orders: orderCount!, connections: connectionCount! } : {}),
          },
          recentDrafts, shops, attention, attentionCount: approvals + assignedTasks, milestone: milestoneRecord(workspaceId, !owner && selected && (isOwnerOnlyTaskKind(selected.task.kind) || selected.task.kind === SOCIAL_COMMENT_TASK_KIND && !socialTaskIds.includes(selected.taskId) || selected.task.kind === PAID_CAMPAIGN_TASK_KIND && !paidTaskIds.includes(selected.taskId) || selected.task.kind === EBAY_PILOT_TASK_KIND && !ebayTaskIds.includes(selected.taskId) || selected.task.kind === STOREFRONT_PILOT_TASK_KIND && !storefrontTaskIds.includes(selected.taskId) || selected.task.approvalRequest && (PRIVATE_APPROVAL_SUBJECTS as readonly string[]).includes(selected.task.approvalRequest.subjectKind)) ? null : selected),
        };
      });
    },
    milestoneOptions(actor: WorkspaceActor, workspaceId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (transaction) => {
        const tasks = await transaction.workspaceTask.findMany({ where: { workspaceId }, select: { id: true, title: true, status: true }, orderBy: [{ title: "asc" }, { id: "asc" }] });
        const selected = await transaction.workspaceLaunchMilestone.findUnique({ where: { workspaceId }, select: { taskId: true } });
        return { tasks, currentTaskId: selected?.taskId ?? null };
      });
    },
    setMilestone(actor: WorkspaceActor, workspaceId: string, input: unknown): Promise<{ milestone: HomeMilestone | null }> {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (transaction) => {
        if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((key) => key !== "taskId")) {
          throw new WorkspaceAccessError(400, "Choose a task as the launch milestone, or explicitly clear it.");
        }
        const { taskId } = input as Record<string, unknown>;
        if (taskId === null) {
          await transaction.workspaceLaunchMilestone.deleteMany({ where: { workspaceId } });
          return { milestone: null };
        }
        if (typeof taskId !== "string" || !taskId.trim() || taskId.length > 200) throw new WorkspaceAccessError(400, "Choose a task from this workspace.");
        if (!await transaction.workspaceTask.findFirst({ where: { id: taskId, workspaceId }, select: { id: true } })) throw new WorkspaceAccessError(404, "Task not found in this workspace.");
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const selectedAt = now();
        const selected = await transaction.workspaceLaunchMilestone.upsert({
          where: { workspaceId }, create: { workspaceId, taskId, selectedById: person.id, selectedByName: person.name, selectedAt },
          update: { taskId, selectedById: person.id, selectedByName: person.name, selectedAt }, select: milestoneSelect,
        });
        return { milestone: milestoneRecord(workspaceId, selected) };
      });
    },
  };
}
