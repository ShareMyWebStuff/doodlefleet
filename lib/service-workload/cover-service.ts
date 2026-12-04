import "server-only";

import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { appendServiceCoverGovernanceAudit } from "@/lib/governance/audit";
import { currentRepresentative, isLinkedMerchant, planEngagementSelect } from "@/lib/service-plans/access";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { activeServiceCover } from "./cover-access";
import { coverIds, coverInstant, coverStoredIds, ServiceCoverError, type ServiceCoverHandover, type ServiceCoverRecord, type ServiceCoverWorkspace } from "./cover-policy";

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
function fields(value: unknown, permitted: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !permitted.includes(key))) throw new ServiceCoverError(400, "Provide only the supported cover details.");
  return value as Record<string, unknown>;
}
function text(value: unknown, label: string, max = 200, optional = false): string {
  if (typeof value !== "string" || !optional && !value.trim() || value.trim().length > max) throw new ServiceCoverError(400, `Record ${label} using ${optional ? "up to" : "1 to"} ${max} characters.`);
  return value.trim();
}
function uuid(value: unknown, label = "request reference") {
  if (typeof value !== "string" || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/iu.test(value)) throw new ServiceCoverError(400, `Use a valid ${label}.`);
  return value;
}
const taskWhere: Prisma.WorkspaceTaskWhereInput = { kind: { in: ["checklist", "service_quality"] }, approvalRequest: null, briefIssue: null, brandGuideReview: null };
const taskSelect = { id: true, kind: true, title: true, assignee: { select: { id: true, name: true } }, dueDate: true, status: true, nextAction: true } as const;
const procedureSelect = { id: true, procedureId: true, number: true, title: true } as const;

async function context(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, engagementId: string, at: Date) {
  const person = await getVerifiedWorkspaceActor(tx, actor);
  const workspace = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { id: true, name: true, ownerId: true } });
  const engagement = await tx.serviceEngagement.findUnique({ where: { id: engagementId }, select: planEngagementSelect });
  if (!workspace || !engagement || engagement.workspaceId !== workspace.id || engagement.merchantUserId !== workspace.ownerId || !isLinkedMerchant(engagement, { id: workspace.ownerId, role: "seller" })) throw new ServiceCoverError(403, "Cover requires this merchant's explicitly linked engagement.");
  const owner = person.id === workspace.ownerId && person.role === "seller";
  const assigned = currentRepresentative(engagement);
  const representative = assigned && await tx.serviceRepresentativeGrant.findFirst({ where: { engagementId, userId: assigned.id, active: true, revokedAt: null }, select: { userId: true } }) ? assigned : null;
  const leads = representative?.id === person.id ? await tx.workspaceCoverLeadGrant.findMany({ where: { workspaceId, engagementId, userId: person.id, grantedById: workspace.ownerId, revokedAt: null, expiresAt: { gt: at } }, orderBy: { id: "asc" } }) : [];
  const cover = !owner && !leads.length ? await activeServiceCover(tx, person.id, workspaceId, at) : null;
  if (!owner && !leads.length && !cover) throw new ServiceCoverError(403, "The owner must explicitly authorise this service lead or hand over named work for a current cover period.");
  return { person, workspace, engagement, representative, owner, leads, cover, role: owner ? "owner" as const : leads.length ? "lead" as const : "cover" as const };
}
type Scope = Awaited<ReturnType<typeof context>>;

async function selectedWork(tx: Prisma.TransactionClient, scope: Scope, taskIds: string[], procedureVersionIds: string[], openOnly: boolean) {
  const tasks = await tx.workspaceTask.findMany({ where: { workspaceId: scope.workspace.id, id: { in: taskIds }, ...taskWhere, ...(openOnly ? { status: { not: "completed" } } : {}) }, select: taskSelect, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { id: "asc" }] });
  const procedures = await tx.serviceProcedureVersion.findMany({ where: { workspaceId: scope.workspace.id, engagementId: scope.engagement.id, id: { in: procedureVersionIds } }, select: procedureSelect, orderBy: [{ title: "asc" }, { number: "desc" }, { id: "asc" }] });
  if (tasks.length !== taskIds.length || procedures.length !== procedureVersionIds.length) throw new ServiceCoverError(400, "Select existing open checklist tasks and exact procedure versions from this merchant. Approval, financial, buyer and other private work cannot be delegated through cover.");
  for (const task of tasks.filter(task => task.kind === "service_quality")) {
    if (!await tx.serviceQualityReview.findFirst({ where: { workspaceId: scope.workspace.id, engagementId: scope.engagement.id, followUpTaskId: task.id, procedureVersionId: { in: procedureVersionIds } }, select: { id: true } })) throw new ServiceCoverError(400, "A quality follow-up requires its exact reviewed procedure version in the same handover.");
  }
  return { tasks: tasks.map(task => ({ ...task, dueDate: task.dueDate?.toISOString().slice(0, 10) ?? null })), procedures };
}
function withinLead(scope: Scope, taskIds: string[], procedureIds: string[], endsAt?: Date) {
  if (scope.owner) return null;
  const lead = scope.leads.find(grant => taskIds.every(id => coverStoredIds(grant.taskIds).includes(id)) && procedureIds.every(id => coverStoredIds(grant.procedureVersionIds).includes(id)) && (!endsAt || grant.expiresAt >= endsAt));
  if (!lead) throw new ServiceCoverError(403, "The proposed work or period exceeds the owner's current delegation to this assigned service lead.");
  return lead;
}
async function replay(tx: Prisma.TransactionClient, workspaceId: string, requestKey: string, action: string, fingerprint: string) {
  const previous = await tx.workspaceCoverEvent.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
  if (previous && (previous.action !== action || previous.fingerprint !== fingerprint)) throw new ServiceCoverError(409, "This request reference belongs to different cover details.");
  return previous;
}
async function event(tx: Prisma.TransactionClient, scope: Scope, input: { action: string; requestKey: string; fingerprint: string; coverId?: string; leadGrantId?: string; at: Date; details?: unknown }) {
  await tx.workspaceCoverEvent.create({ data: { workspaceId: scope.workspace.id, engagementId: scope.engagement.id, actorId: scope.person.id, actorName: scope.person.name, action: input.action, requestKey: input.requestKey, fingerprint: input.fingerprint, coverId: input.coverId, leadGrantId: input.leadGrantId, details: json(input.details ?? {}), outcome: "confirmed", createdAt: input.at } });
  await appendServiceCoverGovernanceAudit(tx, { workspaceId: scope.workspace.id, actor: scope.person, action: input.action, subjectType: input.coverId ? "workspace_cover" : "workspace_cover_lead_grant", subjectId: input.coverId ?? input.leadGrantId!, version: input.fingerprint, outcome: "confirmed", at: input.at, requestKey: input.requestKey });
}
async function record(tx: Prisma.TransactionClient, scope: Scope, id: string, at: Date): Promise<ServiceCoverRecord> {
  const row = await tx.workspaceCover.findFirst({ where: { id, workspaceId: scope.workspace.id, engagementId: scope.engagement.id } });
  if (!row) throw new ServiceCoverError(404, "Cover handover not found for this merchant.");
  const leadReadable = row.leadGrantId && scope.leads.some(grant => grant.id === row.leadGrantId);
  if (!scope.owner && !leadReadable && !(row.operatorId === scope.person.id && scope.cover?.ids.includes(row.id))) throw new ServiceCoverError(403, "This handover is outside your current cover authority.");
  const operator = await tx.user.findUnique({ where: { id: row.operatorId }, select: { id: true, name: true } });
  const current = row.revokedAt || row.endsAt <= at || row.startsAt > at ? null : await activeServiceCover(tx, row.operatorId, row.workspaceId, at);
  const status: ServiceCoverRecord["status"] = row.revokedAt ? "revoked" : row.endsAt <= at ? "expired" : row.startsAt > at ? "scheduled" : current?.ids.includes(row.id) ? "active" : "source_unavailable";
  return { id: row.id, engagementId: row.engagementId, workspaceId: row.workspaceId, workspaceName: scope.workspace.name, operator: operator ?? { id: row.operatorId, name: "Former cover operator" }, createdBy: { id: row.creatorId, name: row.creatorName }, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), revokedAt: row.revokedAt?.toISOString() ?? null, status, taskIds: coverStoredIds(row.taskIds), procedureVersionIds: coverStoredIds(row.procedureVersionIds), handover: row.handover as unknown as ServiceCoverHandover, canRevoke: !row.revokedAt && (scope.owner || Boolean(leadReadable)), href: `/workspaces/${row.workspaceId}/service-cover/${row.id}?engagementId=${encodeURIComponent(row.engagementId)}` };
}
async function view(tx: Prisma.TransactionClient, scope: Scope, at: Date): Promise<ServiceCoverWorkspace> {
  const where = { workspaceId: scope.workspace.id, engagementId: scope.engagement.id };
  const rows = await tx.workspaceCover.findMany({ where: { ...where, ...(scope.owner ? {} : scope.role === "lead" ? { leadGrantId: { in: scope.leads.map(grant => grant.id) } } : { operatorId: scope.person.id, id: { in: scope.cover?.ids ?? [] } }) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  const covers: ServiceCoverRecord[] = [];
  for (const row of rows) covers.push(await record(tx, scope, row.id, at));
  const grants = scope.owner ? await tx.workspaceCoverLeadGrant.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }) : scope.leads;
  const leadGrants: ServiceCoverWorkspace["leadGrants"] = [];
  for (const grant of grants) { const person = await tx.user.findUnique({ where: { id: grant.userId }, select: { id: true, name: true } }); leadGrants.push({ id: grant.id, engagementId: grant.engagementId, user: person ?? { id: grant.userId, name: "Former service lead" }, taskIds: coverStoredIds(grant.taskIds), procedureVersionIds: coverStoredIds(grant.procedureVersionIds), expiresAt: grant.expiresAt.toISOString(), revokedAt: grant.revokedAt?.toISOString() ?? null, grantedBy: { id: grant.grantedById, name: grant.grantedByName }, createdAt: grant.createdAt.toISOString() }); }
  const allowedTasks = scope.owner ? undefined : scope.role === "lead" ? [...new Set(scope.leads.flatMap(grant => coverStoredIds(grant.taskIds)))] : scope.cover?.taskIds ?? [];
  const allowedProcedures = scope.owner ? undefined : scope.role === "lead" ? [...new Set(scope.leads.flatMap(grant => coverStoredIds(grant.procedureVersionIds)))] : scope.cover?.procedureVersionIds ?? [];
  const tasks = await tx.workspaceTask.findMany({ where: { workspaceId: scope.workspace.id, ...taskWhere, status: { not: "completed" }, ...(allowedTasks ? { id: { in: allowedTasks } } : {}) }, select: taskSelect, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { id: "asc" }] });
  const procedures = await tx.serviceProcedureVersion.findMany({ where: { ...where, ...(allowedProcedures ? { id: { in: allowedProcedures } } : {}) }, select: procedureSelect, orderBy: [{ title: "asc" }, { number: "desc" }, { id: "asc" }] });
  let access = null;
  try { access = await getWorkspaceAccess(tx, scope.person, scope.workspace.id, { at, allowCover: true }); } catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; }
  return { workspace: scope.workspace, engagementId: scope.engagement.id, role: scope.role, access, lead: scope.representative, canGrantLead: scope.owner, canCreate: scope.owner || scope.leads.length > 0, leadGrants, covers, tasks: tasks.map(task => ({ ...task, dueDate: task.dueDate?.toISOString().slice(0, 10) ?? null })), procedures };
}

export function createServiceCoverService(configuration: { database: PrismaClient; now?: () => Date }) {
  const { database } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new ServiceCoverError(400, "A valid server timestamp is required."); return at; }
  async function scoped<T>(actor: WorkspaceActor, workspaceId: string, engagementId: string, action: (tx: Prisma.TransactionClient, scope: Scope, at: Date) => Promise<T>) {
    return database.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true)`;
      await tx.$queryRaw`SELECT id FROM service_engagements WHERE id=${engagementId} FOR UPDATE`;
      await lockWorkspace(tx, workspaceId);
      const at = now(), scope = await context(tx, actor, workspaceId, engagementId, at);
      await assertHandoverConnectionOpen(tx, workspaceId);
      await tx.$executeRaw`SELECT set_config('peppypress.cover_workspace',${workspaceId},true),set_config('peppypress.cover_actor',${scope.person.id},true),set_config('peppypress.cover_now',${at.toISOString()},true)`;
      return action(tx, scope, at);
    }, { timeout: 30_000 });
  }
  return {
    list(actor: WorkspaceActor, workspaceId: string, engagementId: string) { return scoped(actor, workspaceId, engagementId, (tx, scope, at) => view(tx, scope, at)); },
    get(actor: WorkspaceActor, workspaceId: string, engagementId: string, coverId: string) { return scoped(actor, workspaceId, engagementId, (tx, scope, at) => record(tx, scope, uuid(coverId, "cover record"), at)); },
    grantLead(actor: WorkspaceActor, workspaceId: string, value: unknown) {
      const input = fields(value, ["engagementId", "userId", "taskIds", "procedureVersionIds", "expiresAt", "requestKey"]), engagementId = text(input.engagementId, "engagement reference"), userId = text(input.userId, "named service lead"), requestKey = uuid(input.requestKey), taskIds = coverIds(input.taskIds, "tasks"), procedureVersionIds = coverIds(input.procedureVersionIds, "procedure versions"), expiresAt = coverInstant(input.expiresAt, "delegation expiry"), fingerprint = hash({ engagementId, userId, taskIds, procedureVersionIds, expiresAt });
      return scoped(actor, workspaceId, engagementId, async (tx, scope, at) => {
        if (!scope.owner) throw new ServiceCoverError(403, "Only the merchant owner can authorise a cover lead.");
        if (await replay(tx, workspaceId, requestKey, "cover_lead_granted", fingerprint)) return view(tx, scope, at);
        if (scope.representative?.id !== userId) throw new ServiceCoverError(403, "Choose the current explicitly assigned representative for this engagement.");
        if (expiresAt <= at || !taskIds.length && !procedureVersionIds.length) throw new ServiceCoverError(400, "Choose specific work and a future delegation expiry.");
        await selectedWork(tx, scope, taskIds, procedureVersionIds, true);
        const grant = await tx.workspaceCoverLeadGrant.create({ data: { workspaceId, engagementId, userId, taskIds, procedureVersionIds, expiresAt, grantedById: scope.person.id, grantedByName: scope.person.name, requestKey, fingerprint, createdAt: at } });
        await event(tx, scope, { action: "cover_lead_granted", requestKey, fingerprint, leadGrantId: grant.id, at, details: { taskCount: taskIds.length, procedureCount: procedureVersionIds.length } });
        return view(tx, scope, at);
      });
    },
    create(actor: WorkspaceActor, workspaceId: string, value: unknown) {
      const input = fields(value, ["engagementId", "operatorId", "operatorEmail", "startsAt", "endsAt", "taskIds", "procedureVersionIds", "handoverNote", "reason", "requestKey"]), engagementId = text(input.engagementId, "engagement reference"), requestKey = uuid(input.requestKey), taskIds = coverIds(input.taskIds, "tasks"), procedureVersionIds = coverIds(input.procedureVersionIds, "procedure versions"), startsAt = coverInstant(input.startsAt, "cover start"), endsAt = coverInstant(input.endsAt, "cover end"), handoverNote = text(input.handoverNote ?? "", "handover note", 4000, true), reason = text(input.reason ?? "Planned service cover for the selected work.", "cover reason", 2000), fingerprint = hash({ engagementId, operatorId: input.operatorId ?? null, operatorEmail: typeof input.operatorEmail === "string" ? input.operatorEmail.trim().toLowerCase() : null, taskIds, procedureVersionIds, startsAt, endsAt, handoverNote, reason });
      return scoped(actor, workspaceId, engagementId, async (tx, scope, at) => {
        if (!scope.owner && !scope.leads.length) throw new ServiceCoverError(403, "Cover does not grant authority to delegate further work.");
        if (await replay(tx, workspaceId, requestKey, "cover_created", fingerprint)) return view(tx, scope, at);
        if (startsAt >= endsAt || endsAt <= at || !taskIds.length && !procedureVersionIds.length) throw new ServiceCoverError(400, "Choose specific work and a cover period ending after its start and now.");
        const lead = withinLead(scope, taskIds, procedureVersionIds, endsAt);
        if (Boolean(input.operatorId) === Boolean(input.operatorEmail)) throw new ServiceCoverError(400, "Identify one named cover operator by account reference or email.");
        const recipient = await tx.user.findFirst({ where: { ...(input.operatorId ? { id: text(input.operatorId, "cover operator") } : { email: text(input.operatorEmail, "cover operator email", 320).toLowerCase() }), emailVerified: true, banned: false, role: { in: ["seller", "admin"] } }, select: { id: true, name: true } });
        if (!recipient || recipient.id === scope.workspace.ownerId) throw new ServiceCoverError(400, "Choose a verified named cover operator other than the merchant owner.");
        const membership = await tx.workspaceMembership.findUnique({ where: { workspaceId_userId: { workspaceId, userId: recipient.id } }, select: { role: true } });
        if (membership?.role === "reviewer") throw new ServiceCoverError(400, "This person is a Reviewer. Cover cannot silently increase an existing Reviewer grant; manage the existing permissions separately.");
        const selected = await selectedWork(tx, scope, taskIds, procedureVersionIds, true), handover: ServiceCoverHandover = { ...selected, note: handoverNote };
        const row = await tx.workspaceCover.create({ data: { workspaceId, engagementId, leadGrantId: lead?.id ?? null, operatorId: recipient.id, creatorId: scope.person.id, creatorName: scope.person.name, startsAt, endsAt, reason, taskIds, procedureVersionIds, handover: json(handover), requestKey, fingerprint, createdAt: at } });
        await event(tx, scope, { action: "cover_created", requestKey, fingerprint, coverId: row.id, at, details: { taskCount: taskIds.length, procedureCount: procedureVersionIds.length, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() } });
        return view(tx, scope, at);
      });
    },
    revoke(actor: WorkspaceActor, workspaceId: string, value: unknown) {
      const input = fields(value, ["engagementId", "coverId", "requestKey"]), engagementId = text(input.engagementId, "engagement reference"), coverId = uuid(input.coverId, "cover reference"), requestKey = uuid(input.requestKey), fingerprint = hash({ engagementId, coverId });
      return scoped(actor, workspaceId, engagementId, async (tx, scope, at) => {
        const row = await record(tx, scope, coverId, at);
        if (!scope.owner && scope.role !== "lead") throw new ServiceCoverError(403, "Only the owner or the currently authorised cover lead can revoke this handover.");
        if (await replay(tx, workspaceId, requestKey, "cover_revoked", fingerprint)) return view(tx, scope, at);
        if (row.revokedAt) return view(tx, scope, at);
        await tx.workspaceCover.updateMany({ where: { id: coverId, workspaceId, engagementId, revokedAt: null }, data: { revokedAt: at } });
        await event(tx, scope, { action: "cover_revoked", requestKey, fingerprint, coverId, at });
        return view(tx, scope, at);
      });
    },
    revokeLead(actor: WorkspaceActor, workspaceId: string, value: unknown) {
      const input = fields(value, ["engagementId", "leadGrantId", "requestKey"]), engagementId = text(input.engagementId, "engagement reference"), leadGrantId = uuid(input.leadGrantId, "lead delegation"), requestKey = uuid(input.requestKey), fingerprint = hash({ engagementId, leadGrantId });
      return scoped(actor, workspaceId, engagementId, async (tx, scope, at) => {
        if (!scope.owner) throw new ServiceCoverError(403, "Only the merchant owner can revoke cover-lead authority.");
        if (await replay(tx, workspaceId, requestKey, "cover_lead_revoked", fingerprint)) return view(tx, scope, at);
        const grant = await tx.workspaceCoverLeadGrant.findFirst({ where: { id: leadGrantId, workspaceId, engagementId } });
        if (!grant) throw new ServiceCoverError(404, "Cover-lead authority not found for this merchant.");
        if (grant.revokedAt) return view(tx, scope, at);
        await tx.workspaceCoverLeadGrant.updateMany({ where: { id: leadGrantId, workspaceId, engagementId, revokedAt: null }, data: { revokedAt: at } });
        await event(tx, scope, { action: "cover_lead_revoked", requestKey, fingerprint, leadGrantId, at });
        return view(tx, scope, at);
      });
    },
  };
}
