import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  currentRepresentative, isLinkedMerchant, planEngagementSelect, ServicePlanError, verifiedPlanActor, withServicePlanAccess,
  type PlanAccess, type PlanEngagement, type ServicePlanActor,
} from "@/lib/service-plans/access";
import { normalizeServicePlanTerms, ServicePlanPolicyError, type ServicePlanTerms } from "@/lib/service-plans/policy";

const versionInclude = {
  submission: { select: { actorId: true, actorName: true, evidence: true, createdAt: true } },
  decision: { select: { decision: true, actorId: true, actorName: true, evidence: true, createdAt: true } },
} as const satisfies Prisma.ServicePlanVersionInclude;
type StoredVersion = Prisma.ServicePlanVersionGetPayload<{ include: typeof versionInclude }>;
export type PlanVersionStatus = "draft" | "pending" | "changes_requested" | "accepted" | "superseded";
export type ServicePlanVersion = {
  version: number; editRevision: number; status: PlanVersionStatus; terms: ServicePlanTerms; changeRequestId: string | null;
  createdAt: Date; updatedAt: Date; submitted: StoredVersion["submission"];
  decision: ({ decision: "accepted" | "changes_requested" } & Omit<NonNullable<StoredVersion["decision"]>, "decision">) | null;
};
export type ServicePlanChange = {
  id: string; baseVersion: number; proposedWork: string; feeEffect: string; allowanceEffect: string; dateEffect: string;
  status: "open" | "accepted"; actorId: string; actorName: string; createdAt: Date; acceptedVersion: number | null;
};
export type NextPlanActor = { id: string | null; name: string; role: "merchant" | "representative" } | null;
const changeSelect = { id: true, baseVersion: true, proposedWork: true, feeEffect: true, allowanceEffect: true, dateEffect: true, status: true, actorId: true, actorName: true, createdAt: true, acceptedVersion: true } as const;

function fields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((field) => !allowed.includes(field))) throw new ServicePlanError(400, "Provide only the supported fields for this action.");
  return input as Record<string, unknown>;
}
function integer(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) throw new ServicePlanError(400, `Provide a valid ${label}.`);
  return value;
}
function page(value: unknown): number {
  const number = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value ?? 1;
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1 || number > 1_000_000) throw new ServicePlanError(400, "Choose a valid page.");
  return number;
}
function text(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 4000 || /\u0000/u.test(value)) throw new ServicePlanError(400, `${label} must contain between 1 and 4000 characters.`);
  return value.trim();
}
function terms(value: unknown, complete = false): ServicePlanTerms {
  try { return normalizeServicePlanTerms(value, { complete }); }
  catch (error) { if (error instanceof ServicePlanPolicyError) throw new ServicePlanError(400, error.message); throw error; }
}
function versionRecord(row: StoredVersion): ServicePlanVersion {
  return {
    version: row.version, editRevision: row.editRevision, status: row.status as PlanVersionStatus,
    terms: terms(row.terms), changeRequestId: row.changeRequestId, createdAt: row.createdAt, updatedAt: row.updatedAt, submitted: row.submission,
    decision: row.decision ? { ...row.decision, decision: row.decision.decision as "accepted" | "changes_requested" } : null,
  };
}
function changeRecord(row: Prisma.ServicePlanChangeGetPayload<{ select: typeof changeSelect }>): ServicePlanChange { return { ...row, status: row.status as "open" | "accepted" }; }
async function latestVersion(transaction: Prisma.TransactionClient, engagementId: string) {
  return transaction.servicePlanVersion.findFirst({ where: { engagementId }, orderBy: { version: "desc" }, include: versionInclude });
}
function stale(latest: StoredVersion | null): never { throw new ServicePlanError(409, `The service plan changed. Current version: ${latest?.version ?? "none"}. Refresh before continuing.`); }
function assertLatest(latest: StoredVersion | null, requested: unknown): asserts latest is StoredVersion {
  if (!latest || latest.version !== integer(requested, "plan version")) stale(latest);
}
function assertRepresentative(access: PlanAccess) {
  if (access.role !== "representative") throw new ServicePlanError(403, "Only the named engagement representative can prepare or submit plan terms.");
}
function repWhere(user: { id: string; email: string }): Prisma.ServiceEngagementWhereInput {
  return { AND: [
    { representativeGrant: { is: { userId: user.id, active: true } } },
    { proposal: { is: { merchantOwnerEmail: { not: user.email.trim().toLowerCase() } } } },
    { OR: [{ merchantUserId: null }, { merchantUserId: { not: user.id } }] },
  ] };
}
function visibleWhere(user: { id: string; email: string; role: string }): Prisma.ServiceEngagementWhereInput {
  return { OR: [repWhere(user), ...(user.role === "seller" ? [{ merchantUserId: user.id, workspace: { is: { ownerId: user.id } }, invitation: { is: { acceptedById: user.id, acceptedAt: { not: null } } } }] : [])] };
}
async function event(transaction: Prisma.TransactionClient, access: PlanAccess, name: string, version: number | null, details: Prisma.InputJsonObject, at: Date) {
  await transaction.servicePlanEvent.create({ data: { engagementId: access.engagement.id, version, event: name, actorId: access.user.id, actorName: access.user.name, details, createdAt: at } });
}
function currentSubmission(access: PlanAccess, latest: StoredVersion | null) {
  return Boolean(latest?.status === "pending" && latest.submission && access.representative && latest.submission.actorId === access.representative.id);
}
async function nextActor(transaction: Prisma.TransactionClient, engagement: PlanEngagement, representative: { id: string; name: string } | null, latest: StoredVersion | null, openChanges: number): Promise<NextPlanActor> {
  if (latest?.status === "pending") {
    if (!representative || latest.submission?.actorId !== representative.id) return null;
    if (!engagement.merchantUserId) return { id: null, name: engagement.proposal.merchantOwnerName, role: "merchant" };
    const merchant = await transaction.user.findUnique({ where: { id: engagement.merchantUserId }, select: { id: true, name: true, role: true, emailVerified: true, banned: true } });
    return merchant?.emailVerified && !merchant.banned && isLinkedMerchant(engagement, merchant) ? { id: merchant.id, name: merchant.name, role: "merchant" } : null;
  }
  if (representative && (!latest || latest.status !== "accepted" || openChanges > 0)) return { ...representative, role: "representative" };
  return null;
}

export function createServicePlanService(config: { database: PrismaClient; now?: () => Date }) {
  const { database } = config;
  const clock = config.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new ServicePlanError(400, "A valid server date is required."); return at; }
  return {
    async navigation(actor: ServicePlanActor) {
      const user = await verifiedPlanActor(database, actor);
      const rows = await database.serviceEngagement.findMany({ where: visibleWhere(user), select: planEngagementSelect });
      return { hasPlans: rows.length > 0, isRepresentative: rows.some((row) => currentRepresentative(row)?.id === user.id), workspaceIds: [...new Set(rows.flatMap((row) => row.workspaceId ? [row.workspaceId] : []))] };
    },
    async list(actor: ServicePlanActor, input?: unknown) {
      const data = fields(input ?? {}, ["workspaceId", "page"]);
      const currentPage = page(data.page);
      if (data.workspaceId !== undefined && (typeof data.workspaceId !== "string" || !data.workspaceId || data.workspaceId.length > 200)) throw new ServicePlanError(400, "Choose a valid workspace filter.");
      return database.$transaction(async (transaction) => {
        const user = await verifiedPlanActor(transaction, actor);
        if (!await transaction.serviceEngagement.findFirst({ where: visibleWhere(user), select: { id: true } })) {
          throw new ServicePlanError(403, "An explicit engagement assignment or redeemed merchant ownership is required.");
        }
        const where: Prisma.ServiceEngagementWhereInput = { AND: [visibleWhere(user), ...(data.workspaceId ? [{ workspaceId: data.workspaceId as string }] : [])] };
        const total = await transaction.serviceEngagement.count({ where });
        const rows = await transaction.serviceEngagement.findMany({ where, select: { ...planEngagementSelect, servicePlan: { select: { currentAcceptedVersion: true, versions: { orderBy: { version: "desc" }, take: 1, include: versionInclude }, _count: { select: { changes: { where: { status: "open" } } } } } } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (currentPage - 1) * 25, take: 25 });
        const records = [];
        for (const row of rows) {
          const latest = row.servicePlan?.versions[0] ?? null;
          const representative = currentRepresentative(row);
          records.push({ engagementId: row.id, workspaceId: row.workspaceId, workspaceName: row.workspace?.name ?? null,
            merchantName: row.proposal.merchantOwnerName, representative, latestVersion: latest?.version ?? null,
            currentAcceptedVersion: row.servicePlan?.currentAcceptedVersion ?? null, status: latest?.status as PlanVersionStatus ?? "not_started",
            nextActor: await nextActor(transaction, row, representative, latest, row.servicePlan?._count.changes ?? 0) });
        }
        return { records, total, page: currentPage, pageSize: 25 };
      });
    },
    get(actor: ServicePlanActor, engagementId: string, input?: unknown) {
      return withServicePlanAccess(database, actor, engagementId, async (transaction, access) => {
        const data = fields(input ?? {}, ["version", "historyPage"]);
        const selectedNumber = data.version === undefined ? undefined : typeof data.version === "string" && /^\d+$/.test(data.version) ? integer(Number(data.version), "plan version") : integer(data.version, "plan version");
        const historyPage = page(data.historyPage);
        const plan = await transaction.servicePlan.findUnique({ where: { engagementId } });
        const latest = await latestVersion(transaction, engagementId);
        const historyTotal = await transaction.servicePlanVersion.count({ where: { engagementId } });
        const historyRecords = await transaction.servicePlanVersion.findMany({ where: { engagementId }, select: { version: true, status: true, updatedAt: true, submission: { select: { createdAt: true } } }, orderBy: { version: "desc" }, skip: (historyPage - 1) * 25, take: 25 });
        const changes = await transaction.servicePlanChange.findMany({ where: { engagementId }, select: changeSelect, orderBy: [{ createdAt: "desc" }, { id: "asc" }] });
        const selected = selectedNumber === undefined ? latest : await transaction.servicePlanVersion.findUnique({ where: { engagementId_version: { engagementId, version: selectedNumber } }, include: versionInclude });
        if (selectedNumber !== undefined && !selected) throw new ServicePlanError(404, "Service plan version not found.");
        const accepted = plan?.currentAcceptedVersion ? await transaction.servicePlanVersion.findUniqueOrThrow({ where: { engagementId_version: { engagementId, version: plan.currentAcceptedVersion } }, include: versionInclude }) : null;
        return {
          engagement: { id: engagementId, workspaceId: access.engagement.workspaceId, workspaceName: access.engagement.workspace?.name ?? null,
            merchant: { id: access.engagement.merchantUserId, name: access.engagement.proposal.merchantOwnerName, email: access.engagement.proposal.merchantOwnerEmail }, representative: access.representative },
          role: access.role,
          permissions: { canPrepare: access.role === "representative" && (!selected || selected.version === latest?.version), canDecide: access.role === "merchant" && selected?.version === latest?.version && Boolean(currentSubmission(access, latest)), canRaiseChange: accepted !== null },
          latestVersion: latest?.version ?? null, currentAcceptedVersion: accepted ? versionRecord(accepted) : null, selectedVersion: selected ? versionRecord(selected) : null,
          history: { records: historyRecords.map((row) => ({ version: row.version, status: row.status as PlanVersionStatus, updatedAt: row.updatedAt, submittedAt: row.submission?.createdAt ?? null })), total: historyTotal, page: historyPage, pageSize: 25 },
          changes: changes.map(changeRecord), nextActor: await nextActor(transaction, access.engagement, access.representative, latest, changes.filter((change) => change.status === "open").length),
        };
      });
    },
    saveDraft(actor: ServicePlanActor, engagementId: string, input: unknown): Promise<ServicePlanVersion> {
      return withServicePlanAccess(database, actor, engagementId, async (transaction, access) => {
        assertRepresentative(access);
        const data = fields(input, ["baseVersion", "editRevision", "terms", "changeRequestId"]);
        const latest = await latestVersion(transaction, engagementId);
        if (latest) { assertLatest(latest, data.baseVersion); if (latest.editRevision !== integer(data.editRevision, "draft edit revision")) stale(latest); }
        else if (data.baseVersion !== null || data.editRevision !== null) stale(null);
        // A draft can be incomplete or patched. Missing fields preserve the
        // latest draft/snapshot; explicit null clears a term to unknown.
        const patch = fields(data.terms, Object.keys(normalizeServicePlanTerms({})));
        const cleanTerms = terms({ ...(latest ? terms(latest.terms) : {}), ...patch });
        let changeRequestId: string | null = null;
        const candidate = data.changeRequestId === undefined ? latest?.changeRequestId ?? null : data.changeRequestId;
        if (candidate !== null) {
          if (typeof candidate !== "string" || !candidate || candidate.length > 200) throw new ServicePlanError(400, "Choose an open change request from this engagement.");
          const change = await transaction.servicePlanChange.findFirst({ where: { id: candidate, engagementId }, select: { status: true } });
          if (!change || change.status !== "open") {
            if (data.changeRequestId !== undefined) throw new ServicePlanError(409, "Only an open change request in this engagement can be linked to a draft.");
          } else changeRequestId = candidate;
        }
        const material = !latest || JSON.stringify(cleanTerms) !== JSON.stringify(terms(latest.terms)) || changeRequestId !== latest.changeRequestId;
        if (latest && !material && ["draft", "pending"].includes(latest.status)) return versionRecord(latest);
        const at = now();
        await transaction.servicePlan.upsert({ where: { engagementId }, create: { engagementId }, update: {} });
        if (latest?.status === "draft") {
          const row = await transaction.servicePlanVersion.update({ where: { engagementId_version: { engagementId, version: latest.version } }, data: { terms: cleanTerms, changeRequestId, editRevision: { increment: 1 }, updatedAt: at }, include: versionInclude });
          await event(transaction, access, "draft_saved", row.version, { editRevision: row.editRevision }, at);
          return versionRecord(row);
        }
        if (latest?.status === "pending") {
          await transaction.servicePlanVersion.update({ where: { engagementId_version: { engagementId, version: latest.version } }, data: { status: "superseded", updatedAt: at } });
          await event(transaction, access, "superseded", latest.version, { reason: "Plan terms changed", nextVersion: latest.version + 1 }, at);
        }
        const row = await transaction.servicePlanVersion.create({ data: { engagementId, version: (latest?.version ?? 0) + 1, editRevision: 1, status: "draft", terms: cleanTerms, changeRequestId, createdAt: at, updatedAt: at }, include: versionInclude });
        await event(transaction, access, "draft_saved", row.version, { editRevision: row.editRevision }, at);
        return versionRecord(row);
      });
    },
    submit(actor: ServicePlanActor, engagementId: string, input: unknown): Promise<ServicePlanVersion> {
      return withServicePlanAccess(database, actor, engagementId, async (transaction, access) => {
        assertRepresentative(access);
        const data = fields(input, ["version", "editRevision", "evidence"]);
        const latest = await latestVersion(transaction, engagementId);
        assertLatest(latest, data.version);
        if (latest.editRevision !== integer(data.editRevision, "draft edit revision")) stale(latest);
        if (latest.status === "pending" && latest.submission?.actorId === access.user.id) return versionRecord(latest);
        if (latest.status !== "draft") throw new ServicePlanError(409, `Create a draft before submitting. Current version: ${latest.version}.`);
        terms(latest.terms, true);
        const evidence = text(data.evidence, "Representative submission evidence");
        const at = now();
        await transaction.servicePlanSubmission.create({ data: { engagementId, version: latest.version, actorId: access.user.id, actorName: access.user.name, evidence, createdAt: at } });
        const row = await transaction.servicePlanVersion.update({ where: { engagementId_version: { engagementId, version: latest.version } }, data: { status: "pending", updatedAt: at }, include: versionInclude });
        await event(transaction, access, "submitted", latest.version, { editRevision: latest.editRevision }, at);
        return versionRecord(row);
      });
    },
    decide(actor: ServicePlanActor, engagementId: string, input: unknown): Promise<ServicePlanVersion> {
      return withServicePlanAccess(database, actor, engagementId, async (transaction, access) => {
        if (access.role !== "merchant") throw new ServicePlanError(403, "Only the named merchant who redeemed this engagement can record a plan decision.");
        const data = fields(input, ["version", "decision", "evidence"]);
        const latest = await latestVersion(transaction, engagementId);
        assertLatest(latest, data.version);
        if (data.decision !== "accepted" && data.decision !== "changes_requested") throw new ServicePlanError(400, "Accept this version or request changes.");
        if (latest.status === data.decision && latest.decision?.decision === data.decision) return versionRecord(latest);
        if (!currentSubmission(access, latest)) throw new ServicePlanError(409, `This version is not awaiting a current two-party decision. Current version: ${latest.version}.`);
        const evidence = text(data.evidence, "Merchant decision evidence");
        const at = now();
        if (data.decision === "accepted" && latest.changeRequestId) {
          const change = await transaction.servicePlanChange.findFirst({ where: { id: latest.changeRequestId, engagementId, status: "open" }, select: { id: true } });
          if (!change) throw new ServicePlanError(409, "The linked change request is no longer open. Prepare a new plan version.");
          await transaction.servicePlanChange.update({ where: { id: change.id }, data: { status: "accepted", acceptedVersion: latest.version } });
        }
        await transaction.servicePlanDecision.create({ data: { engagementId, version: latest.version, decision: data.decision, actorId: access.user.id, actorName: access.user.name, evidence, createdAt: at } });
        const row = await transaction.servicePlanVersion.update({ where: { engagementId_version: { engagementId, version: latest.version } }, data: { status: data.decision, updatedAt: at }, include: versionInclude });
        if (data.decision === "accepted") await transaction.servicePlan.update({ where: { engagementId }, data: { currentAcceptedVersion: latest.version } });
        await event(transaction, access, data.decision, latest.version, { changeRequestId: latest.changeRequestId }, at);
        return versionRecord(row);
      });
    },
    raiseChange(actor: ServicePlanActor, engagementId: string, input: unknown): Promise<ServicePlanChange> {
      return withServicePlanAccess(database, actor, engagementId, async (transaction, access) => {
        const data = fields(input, ["requestKey", "baseVersion", "proposedWork", "feeEffect", "allowanceEffect", "dateEffect"]);
        if (typeof data.requestKey !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.requestKey)) throw new ServicePlanError(400, "Provide a valid change request key.");
        const existing = await transaction.servicePlanChange.findUnique({ where: { engagementId_requestKey: { engagementId, requestKey: data.requestKey } }, select: changeSelect });
        if (existing) return changeRecord(existing);
        const plan = await transaction.servicePlan.findUnique({ where: { engagementId } });
        if (!plan?.currentAcceptedVersion) throw new ServicePlanError(409, "Accept a service plan before raising a scope change.");
        if (integer(data.baseVersion, "accepted base version") !== plan.currentAcceptedVersion) throw new ServicePlanError(409, `The accepted service plan changed. Current accepted version: ${plan.currentAcceptedVersion}.`);
        const at = now();
        const row = await transaction.servicePlanChange.create({ data: { engagementId, requestKey: data.requestKey, baseVersion: plan.currentAcceptedVersion,
          proposedWork: text(data.proposedWork, "Proposed work"), feeEffect: text(data.feeEffect, "Fee effect"), allowanceEffect: text(data.allowanceEffect, "Allowance effect"), dateEffect: text(data.dateEffect, "Date effect"), actorId: access.user.id, actorName: access.user.name, createdAt: at }, select: changeSelect });
        await event(transaction, access, "change_raised", plan.currentAcceptedVersion, { changeRequestId: row.id }, at);
        return changeRecord(row);
      });
    },
  };
}
