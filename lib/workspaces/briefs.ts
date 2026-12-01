import "server-only";

import type { BrandBrief, Prisma, PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { BriefPolicyError, BRIEF_CHECK_KINDS, BRIEF_FINDING_TYPES, BRIEF_ISSUE_KINDS, normalizeBriefContent, safeBriefUrl, type BriefContent } from "@/lib/workspaces/brief-policy";
import { createWorkspaceTaskInTransaction } from "@/lib/workspaces/tasks";
import { TASK_STATUSES, type TaskStatus } from "@/lib/workspaces/task-policy";

const personSelect = { id: true, name: true } as const;
const rangeSelect = { id: true, title: true, description: true, launchPriority: true, formats: true, variants: true, rationale: true, salesChannels: true, deliveryCountries: true, listingId: true, listing: { select: { id: true, title: true, status: true } } } as const;
const findingSelect = { id: true, type: true, basis: true, statement: true, source: true, url: true, actorName: true, createdAt: true } as const;
const checkSelect = { id: true, kind: true, value: true, result: true, source: true, url: true, checkedById: true, checkedByName: true, checkedAt: true } as const;
const completionSelect = { evidence: true, actorName: true, createdAt: true } as const;
const issueInclude = {
  assignee: { select: personSelect }, rangeItem: { select: { title: true, listingId: true } },
  task: { select: { id: true, status: true, version: true, nextAction: true, assigneeId: true, assignee: { select: personSelect }, completions: { orderBy: { taskVersion: "desc" }, take: 1, select: completionSelect } } },
  completions: { orderBy: { issueVersion: "desc" }, take: 1, select: completionSelect },
} as const satisfies Prisma.BriefIssueInclude;
const versionInclude = { decision: { select: { decision: true, actorId: true, actorName: true, comments: true, createdAt: true } } } as const;
type StoredRange = Prisma.BriefRangeItemGetPayload<{ select: typeof rangeSelect }>;
type StoredIssue = Prisma.BriefIssueGetPayload<{ include: typeof issueInclude }>;
type StoredVersion = Prisma.BriefVersionGetPayload<{ include: typeof versionInclude }>;
export type BriefRange = Omit<StoredRange, "listing"> & { listing: { id: string; title: string } | null };
export type BriefFindingRecord = Prisma.BriefFindingGetPayload<{ select: typeof findingSelect }>;
export type BriefCheckRecord = Prisma.BriefNameCheckGetPayload<{ select: typeof checkSelect }>;
export type BriefIssueRecord = {
  id: string; rangeItemId: string | null; rangeItemTitle: string | null; kind: string; title: string;
  assignee: { id: string; name: string } | null; status: TaskStatus; nextAction: string | null; expectedEvidence: string;
  version: number; taskId: string | null; taskHref: string | null; needsReassignment: boolean;
  evidence: string | null; completedByName: string | null; completedAt: Date | string | null;
};
export type BriefSnapshot = { title: string; content: BriefContent; rangeItems: BriefRange[]; findings: BriefFindingRecord[]; nameChecks: BriefCheckRecord[]; outstandingItems: BriefIssueRecord[] };
export type BriefReviewVersion = {
  version: number; sourceRevision: number; status: "pending" | "changes_requested" | "accepted" | "superseded";
  scope: string; changeSummary: string; reviewer: { id: string; name: string }; submittedBy: { id: string; name: string }; submittedAt: Date;
  decision: ({ decision: "accepted" | "changes_requested" } & Omit<NonNullable<StoredVersion["decision"]>, "decision">) | null;
  snapshot: BriefSnapshot; changesSincePrevious: { field: string; before: string; after: string }[];
};

function fields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((key) => !allowed.includes(key))) throw new WorkspaceAccessError(400, "Provide only the supported fields for this brief action.");
  return input as Record<string, unknown>;
}
function text(value: unknown, label: string, max = 4000): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /\u0000/u.test(value)) throw new WorkspaceAccessError(400, `${label} must contain between 1 and ${max} characters.`);
  return value.trim();
}
function optionalText(value: unknown, label: string, max = 4000): string | null { return value === undefined || value === null || value === "" || (typeof value === "string" && !value.trim()) ? null : text(value, label, max); }
function integer(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) throw new WorkspaceAccessError(400, `Provide a valid ${label}.`);
  return value;
}
function page(value: unknown): number {
  const number = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value ?? 1;
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1 || number > 1_000_000) throw new WorkspaceAccessError(400, "Choose a valid history page.");
  return number;
}
function content(value: unknown): BriefContent {
  try { return normalizeBriefContent(value); } catch (error) { if (error instanceof BriefPolicyError) throw new WorkspaceAccessError(400, error.message); throw error; }
}
function url(value: unknown): string | null {
  try { return safeBriefUrl(value); } catch (error) { if (error instanceof BriefPolicyError) throw new WorkspaceAccessError(400, error.message); throw error; }
}
function briefHeader(row: BrandBrief) { return { id: row.id, title: row.title, editRevision: row.editRevision, content: content(row.content), createdAt: row.createdAt, updatedAt: row.updatedAt }; }
function rangeRecord(row: StoredRange): BriefRange { return { ...row, listing: row.listing?.status === "draft" ? { id: row.listing.id, title: row.listing.title } : null }; }
function cloneJson<T>(value: unknown): T { return JSON.parse(JSON.stringify(value)) as T; }
function versionRecord(row: StoredVersion, access: WorkspaceAccess): BriefReviewVersion {
  const snapshot = cloneJson<BriefSnapshot>(row.snapshot);
  if (access.role === "reviewer") for (const issue of snapshot.outstandingItems) { issue.taskHref = null; if (issue.taskId) issue.evidence = null; }
  return {
    version: row.version, sourceRevision: row.sourceRevision, status: row.status as BriefReviewVersion["status"], scope: row.scope, changeSummary: row.changeSummary,
    reviewer: { id: row.reviewerId, name: row.reviewerName }, submittedBy: { id: row.submittedById, name: row.submittedByName }, submittedAt: row.submittedAt,
    decision: row.decision ? { ...row.decision, decision: row.decision.decision as "accepted" | "changes_requested" } : null,
    snapshot, changesSincePrevious: cloneJson<BriefReviewVersion["changesSincePrevious"]>(row.changesSincePrevious),
  };
}
async function eligiblePeople(transaction: Prisma.TransactionClient, access: WorkspaceAccess) {
  return transaction.user.findMany({ where: { emailVerified: true, banned: false, OR: [{ id: access.ownerId, role: "seller" }, { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "operator" } } }] }, select: personSelect, orderBy: [{ name: "asc" }, { id: "asc" }] });
}
async function eligibleAssignee(transaction: Prisma.TransactionClient, access: WorkspaceAccess, value: unknown): Promise<string> {
  if (typeof value !== "string" || !(await eligiblePeople(transaction, access)).some((person) => person.id === value)) throw new WorkspaceAccessError(400, "Choose a current verified workspace owner or Operator.");
  return value;
}
function issueRecord(row: StoredIssue, access: WorkspaceAccess, eligible: ReadonlySet<string>): BriefIssueRecord {
  const task = row.task;
  const assignee = task ? task.assignee : row.assignee;
  const status = (task?.status ?? row.status) as TaskStatus;
  const completed = task ? task.completions[0] : row.completions[0];
  return {
    id: row.id, rangeItemId: row.rangeItemId, rangeItemTitle: row.rangeItem?.title ?? null, kind: row.kind, title: row.title,
    assignee, status, nextAction: task ? task.nextAction : row.nextAction, expectedEvidence: row.expectedEvidence, version: task?.version ?? row.version,
    taskId: row.taskId, taskHref: row.taskId && access.role !== "reviewer" ? `/workspaces/${encodeURIComponent(access.id)}/work/${encodeURIComponent(row.taskId)}` : null,
    needsReassignment: status !== "completed" && (!assignee || !eligible.has(assignee.id)),
    evidence: task && access.role === "reviewer" ? null : completed?.evidence ?? null, completedByName: completed?.actorName ?? null, completedAt: completed?.createdAt ?? null,
  };
}
async function readIssue(transaction: Prisma.TransactionClient, access: WorkspaceAccess, briefId: string, id: string): Promise<BriefIssueRecord> {
  const row = await transaction.briefIssue.findFirst({ where: { id, briefId, workspaceId: access.id }, include: issueInclude });
  if (!row) throw new WorkspaceAccessError(404, "Brief issue not found.");
  return issueRecord(row, access, new Set((await eligiblePeople(transaction, access)).map((person) => person.id)));
}
async function readBrief(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, id: string) {
  if (typeof id !== "string" || !id || id.length > 200) throw new WorkspaceAccessError(404, "Brief not found.");
  const row = await transaction.brandBrief.findFirst({ where: { id, workspaceId: access.id } });
  if (!row) throw new WorkspaceAccessError(404, "Brief not found.");
  if (access.role === "reviewer" && !await transaction.briefVersion.findFirst({ where: { briefId: id, reviewerId: actor.id, authorizedById: access.ownerId, authorizedAt: { not: null } }, select: { version: true } })) throw new WorkspaceAccessError(403, "You are not assigned to review this brief.");
  return row;
}
async function event(transaction: Prisma.TransactionClient, briefId: string, actor: { id: string; name: string }, name: string, details: Prisma.InputJsonObject, at: Date, version: number | null = null) {
  await transaction.briefEvent.create({ data: { briefId, version, event: name, actorId: actor.id, actorName: actor.name, details, createdAt: at } });
}
async function materialEdit(transaction: Prisma.TransactionClient, brief: BrandBrief, actor: { id: string; name: string }, name: string, details: Prisma.InputJsonObject, at: Date) {
  const pending = await transaction.briefVersion.findMany({ where: { briefId: brief.id, status: "pending" }, select: { version: true } });
  for (const version of pending) {
    await transaction.briefVersion.update({ where: { briefId_version: { briefId: brief.id, version: version.version } }, data: { status: "superseded" } });
    await event(transaction, brief.id, actor, "superseded", { reason: "Creative brief changed", nextRevision: brief.editRevision + 1 }, at, version.version);
  }
  const updated = await transaction.brandBrief.update({ where: { id: brief.id }, data: { editRevision: { increment: 1 }, updatedAt: at } });
  await event(transaction, brief.id, actor, name, { ...details, sourceRevision: updated.editRevision }, at);
  return updated;
}
function checkRevision(brief: BrandBrief, value: unknown) { if (integer(value, "brief edit revision") !== brief.editRevision) throw new WorkspaceAccessError(409, `The brief changed. Current revision: ${brief.editRevision}. Refresh before saving.`); }
async function reviewerChoices(transaction: Prisma.TransactionClient, access: WorkspaceAccess) {
  const owner = await transaction.user.findFirst({ where: { id: access.ownerId, role: "seller", emailVerified: true, banned: false }, select: personSelect });
  const reviewers = access.role === "owner" ? await transaction.user.findMany({ where: { emailVerified: true, banned: false, role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "reviewer" } } }, select: personSelect, orderBy: [{ name: "asc" }, { id: "asc" }] }) : [];
  return [...(owner ? [{ ...owner, role: "owner" as const }] : []), ...reviewers.map((person) => ({ ...person, role: "reviewer" as const }))];
}
async function chooseReviewer(transaction: Prisma.TransactionClient, access: WorkspaceAccess, value: unknown) {
  const id = value === undefined || value === null || value === "" ? access.ownerId : value;
  if (access.role !== "owner" && id !== access.ownerId) throw new WorkspaceAccessError(403, "Only the owner can authorise a Reviewer for this version.");
  const person = (await reviewerChoices(transaction, access)).find((candidate) => candidate.id === id);
  if (!person) throw new WorkspaceAccessError(400, "Choose the verified workspace owner or a current verified Reviewer.");
  return person;
}
function canDecide(access: WorkspaceAccess, actor: WorkspaceActor, brief: BrandBrief, version: StoredVersion | null) {
  return Boolean(version?.status === "pending" && version.sourceRevision === brief.editRevision && version.reviewerId === actor.id &&
    ((access.role === "owner" && actor.id === access.ownerId) || (access.role === "reviewer" && version.authorizedById === access.ownerId && version.authorizedAt)));
}

export function createBriefService(config: { database: PrismaClient; now?: () => Date }) {
  const { database } = config;
  const clock = config.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server date is required."); return at; }
  async function material(transaction: Prisma.TransactionClient, access: WorkspaceAccess, brief: BrandBrief): Promise<BriefSnapshot> {
    const rangeItems = (await transaction.briefRangeItem.findMany({ where: { briefId: brief.id, workspaceId: access.id }, select: rangeSelect, orderBy: [{ launchPriority: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }] })).map(rangeRecord);
    const findings = await transaction.briefFinding.findMany({ where: { briefId: brief.id }, select: findingSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    const nameChecks = await transaction.briefNameCheck.findMany({ where: { briefId: brief.id }, select: checkSelect, orderBy: [{ sequence: "asc" }, { id: "asc" }] });
    const eligible = new Set((await eligiblePeople(transaction, access)).map((person) => person.id));
    const issues = (await transaction.briefIssue.findMany({ where: { briefId: brief.id, workspaceId: access.id }, include: issueInclude, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })).map((issue) => issueRecord(issue, access, eligible));
    return { title: brief.title, content: content(brief.content), rangeItems, findings, nameChecks, outstandingItems: issues.filter((issue) => issue.status !== "completed") };
  }
  async function linkTask(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, briefId: string, issueId: string, required: boolean) {
    const issue = await transaction.briefIssue.findFirst({ where: { id: issueId, briefId, workspaceId: access.id }, include: { rangeItem: { select: { listingId: true } } } });
    if (!issue) throw new WorkspaceAccessError(404, "Brief issue not found.");
    if (issue.taskId) return readIssue(transaction, access, briefId, issue.id);
    if (issue.status === "completed") throw new WorkspaceAccessError(409, "Reopen this issue before linking a task.");
    const listingId = issue.rangeItem?.listingId;
    const listing = listingId ? await transaction.listing.findFirst({ where: { id: listingId, workspaceId: access.id, status: "draft" }, select: { id: true } }) : null;
    if (!listing) { if (required) throw new WorkspaceAccessError(409, "Link the range item to a real draft in this workspace before creating its task."); return readIssue(transaction, access, briefId, issue.id); }
    const source = { missing_asset: "01.07", unresolved_right: "04.08", open_decision: "16.03" }[issue.kind];
    const task = await createWorkspaceTaskInTransaction(transaction, access, actor, { checklistSourceId: source, title: issue.title, expectedEvidence: issue.expectedEvidence, evidenceRequired: true, dueDate: null, assigneeId: issue.assigneeId, listingId: listing.id }, { now, initialNextAction: issue.nextAction, initialStatus: issue.status });
    const at = now();
    await transaction.briefIssue.update({ where: { id: issue.id }, data: { taskId: task.id, updatedAt: at } });
    await event(transaction, briefId, await getVerifiedWorkspaceActor(transaction, actor), "issue_task_linked", { issueId, taskId: task.id }, at);
    return readIssue(transaction, access, briefId, issue.id);
  }
  return {
    list(actor: WorkspaceActor, workspaceId: string, input?: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:read", async (transaction, access) => {
        const data = fields(input ?? {}, ["page"]); const currentPage = page(data.page);
        const where: Prisma.BrandBriefWhereInput = { workspaceId, ...(access.role === "reviewer" ? { versions: { some: { reviewerId: actor.id, authorizedById: access.ownerId, authorizedAt: { not: null } } } } : {}) };
        const total = await transaction.brandBrief.count({ where });
        const rows = await transaction.brandBrief.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (currentPage - 1) * 25, take: 25, include: { versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, sourceRevision: true, status: true } }, issues: { select: { status: true, task: { select: { status: true } } } } } });
        return { access, records: rows.map((row) => ({ id: row.id, title: row.title, editRevision: row.editRevision, currentAcceptedVersion: row.currentAcceptedVersion, latestVersion: row.versions[0]?.version ?? null, status: row.versions[0]?.sourceRevision === row.editRevision ? row.versions[0].status : "draft", openIssueCount: row.issues.filter((issue) => (issue.task?.status ?? issue.status) !== "completed").length, updatedAt: row.updatedAt })), total, page: currentPage, pageSize: 25 };
      });
    },
    create(actor: WorkspaceActor, workspaceId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:edit", async (transaction) => {
        const data = fields(input, ["title"]); const at = now();
        const row = await transaction.brandBrief.create({ data: { workspaceId, title: text(data.title, "Brief title", 200), content: content({}), createdAt: at, updatedAt: at } });
        await event(transaction, row.id, await getVerifiedWorkspaceActor(transaction, actor), "created", {}, at);
        return briefHeader(row);
      });
    },
    get(actor: WorkspaceActor, workspaceId: string, briefId: string, input?: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:read", async (transaction, access) => {
        const brief = await readBrief(transaction, access, actor, briefId);
        const data = fields(input ?? {}, ["version", "historyPage"]); const historyPage = page(data.historyPage);
        const selectedNumber = data.version === undefined ? undefined : integer(typeof data.version === "string" && /^\d+$/.test(data.version) ? Number(data.version) : data.version, "brief version");
        const live = await material(transaction, access, brief);
        const allIssues = await transaction.briefIssue.findMany({ where: { briefId, workspaceId }, include: issueInclude, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
        const eligible = await eligiblePeople(transaction, access);
        const latest = await transaction.briefVersion.findFirst({ where: { briefId }, orderBy: { version: "desc" }, include: versionInclude });
        const selected = selectedNumber === undefined ? latest : await transaction.briefVersion.findUnique({ where: { briefId_version: { briefId, version: selectedNumber } }, include: versionInclude });
        if (selectedNumber !== undefined && !selected) throw new WorkspaceAccessError(404, "Brief version not found.");
        const accepted = brief.currentAcceptedVersion ? await transaction.briefVersion.findUniqueOrThrow({ where: { briefId_version: { briefId, version: brief.currentAcceptedVersion } }, include: versionInclude }) : null;
        const total = await transaction.briefVersion.count({ where: { briefId } });
        const history = await transaction.briefVersion.findMany({ where: { briefId }, select: { version: true, status: true, submittedAt: true }, orderBy: { version: "desc" }, skip: (historyPage - 1) * 25, take: 25 });
        const reviewers = access.role !== "reviewer" ? await reviewerChoices(transaction, access) : [];
        const drafts = access.role !== "reviewer" ? await transaction.listing.findMany({ where: { workspaceId, status: "draft" }, select: { id: true, title: true }, orderBy: [{ title: "asc" }, { id: "asc" }] }) : [];
        return {
          access, permissions: { canEdit: access.role !== "reviewer", canManageWork: access.role !== "reviewer", canSubmit: access.role !== "reviewer", canAuthorize: access.role === "owner" && selected?.status === "pending" && selected.sourceRevision === brief.editRevision, canDecide: canDecide(access, actor, brief, selected), canViewTasks: access.role !== "reviewer" },
          brief: briefHeader(brief), rangeItems: live.rangeItems, findings: live.findings, nameChecks: live.nameChecks,
          issues: allIssues.map((issue) => issueRecord(issue, access, new Set(eligible.map((person) => person.id)))),
          options: { assignees: access.role !== "reviewer" ? eligible : [], reviewers, drafts },
          latestVersion: latest?.version ?? null, selectedVersion: selected ? versionRecord(selected, access) : null, currentAcceptedVersion: accepted ? versionRecord(accepted, access) : null,
          history: { records: history.map((row) => ({ ...row, status: row.status as BriefReviewVersion["status"] })), total, page: historyPage, pageSize: 25 },
        };
      });
    },
    saveDraft(actor: WorkspaceActor, workspaceId: string, briefId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:edit", async (transaction, access) => {
        const brief = await readBrief(transaction, access, actor, briefId); const data = fields(input, ["editRevision", "title", "content"]); checkRevision(brief, data.editRevision);
        const title = text(data.title, "Brief title", 200); const clean = content({ ...content(brief.content), ...fields(data.content, Object.keys(content({}))) });
        if (title === brief.title && JSON.stringify(clean) === JSON.stringify(content(brief.content))) return briefHeader(brief);
        const at = now(); await transaction.brandBrief.update({ where: { id: briefId }, data: { title, content: clean } });
        return briefHeader(await materialEdit(transaction, brief, await getVerifiedWorkspaceActor(transaction, actor), "draft_saved", {}, at));
      });
    },
    saveRangeItem(actor: WorkspaceActor, workspaceId: string, briefId: string, input: unknown): Promise<BriefRange> {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:edit", async (transaction, access) => {
        const brief = await readBrief(transaction, access, actor, briefId); const data = fields(input, ["editRevision", "id", "title", "description", "launchPriority", "formats", "variants", "rationale", "salesChannels", "deliveryCountries", "listingId"]); checkRevision(brief, data.editRevision);
        const existing = data.id === undefined || data.id === null ? null : await transaction.briefRangeItem.findFirst({ where: { id: text(data.id, "Range item ID", 200), briefId, workspaceId }, select: rangeSelect });
        if (data.id && !existing) throw new WorkspaceAccessError(404, "Range item not found.");
        const listingId = optionalText(data.listingId, "Draft listing ID", 200);
        if (listingId && !await transaction.listing.findFirst({ where: { id: listingId, workspaceId, status: "draft" }, select: { id: true } })) throw new WorkspaceAccessError(404, "Draft not found in this workspace.");
        if (existing && existing.listingId !== listingId && await transaction.briefIssue.findFirst({ where: { rangeItemId: existing.id, briefId, taskId: { not: null } }, select: { id: true } })) throw new WorkspaceAccessError(409, "A range item with a linked task cannot be moved to a different draft.");
        const launchPriority = data.launchPriority === null || data.launchPriority === undefined ? null : integer(data.launchPriority, "launch priority");
        const clean = { title: text(data.title, "Range item title", 200), description: optionalText(data.description, "Description"), launchPriority, formats: optionalText(data.formats, "Formats"), variants: optionalText(data.variants, "Variants"), rationale: optionalText(data.rationale, "Rationale"), salesChannels: optionalText(data.salesChannels, "Sales channels"), deliveryCountries: optionalText(data.deliveryCountries, "Delivery countries"), listingId };
        if (existing && Object.entries(clean).every(([key, value]) => existing[key as keyof typeof clean] === value)) return rangeRecord(existing);
        const at = now(); const row = existing ? await transaction.briefRangeItem.update({ where: { id: existing.id }, data: { ...clean, updatedAt: at }, select: rangeSelect }) : await transaction.briefRangeItem.create({ data: { briefId, workspaceId, ...clean, createdAt: at, updatedAt: at }, select: rangeSelect });
        await materialEdit(transaction, brief, await getVerifiedWorkspaceActor(transaction, actor), "range_saved", { rangeItemId: row.id }, at);
        return rangeRecord(row);
      });
    },
    saveFinding(actor: WorkspaceActor, workspaceId: string, briefId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:edit", async (transaction, access) => {
        const brief = await readBrief(transaction, access, actor, briefId); const data = fields(input, ["editRevision", "id", "type", "basis", "statement", "source", "url"]); checkRevision(brief, data.editRevision);
        if (!(BRIEF_FINDING_TYPES as readonly unknown[]).includes(data.type) || !["evidence", "assumption"].includes(data.basis as string)) throw new WorkspaceAccessError(400, "Choose a finding type and label evidence or assumption.");
        const clean = { type: data.type as string, basis: data.basis as string, statement: text(data.statement, "Finding"), source: optionalText(data.source, "Source"), url: url(data.url) };
        if (clean.basis === "evidence" && !clean.source && !clean.url) throw new WorkspaceAccessError(400, "Evidence requires a source or a safe HTTP/HTTPS URL.");
        const existing = data.id === undefined || data.id === null ? null : await transaction.briefFinding.findFirst({ where: { id: text(data.id, "Finding ID", 200), briefId } });
        if (data.id && !existing) throw new WorkspaceAccessError(404, "Finding not found.");
        if (existing && Object.entries(clean).every(([key, value]) => existing[key as keyof typeof clean] === value)) return transaction.briefFinding.findUniqueOrThrow({ where: { id: existing.id }, select: findingSelect });
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const row = existing ? await transaction.briefFinding.update({ where: { id: existing.id }, data: { ...clean, updatedAt: at }, select: findingSelect }) : await transaction.briefFinding.create({ data: { briefId, ...clean, actorId: person.id, actorName: person.name, createdAt: at, updatedAt: at }, select: findingSelect });
        await materialEdit(transaction, brief, person, "finding_saved", { findingId: row.id }, at); return row;
      });
    },
    recordNameCheck(actor: WorkspaceActor, workspaceId: string, briefId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:edit", async (transaction, access) => {
        const brief = await readBrief(transaction, access, actor, briefId); const data = fields(input, ["editRevision", "kind", "value", "result", "source", "url"]); checkRevision(brief, data.editRevision);
        if (!(BRIEF_CHECK_KINDS as readonly unknown[]).includes(data.kind)) throw new WorkspaceAccessError(400, "Choose a name, domain or social handle check.");
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const row = await transaction.briefNameCheck.create({ data: { briefId, kind: data.kind as string, value: text(data.value, "Checked value"), result: text(data.result, "Check result"), source: optionalText(data.source, "Check source"), url: url(data.url), checkedById: person.id, checkedByName: person.name, checkedAt: at }, select: checkSelect });
        await materialEdit(transaction, brief, person, "check_recorded", { checkId: row.id }, at); return row;
      });
    },
    createIssue(actor: WorkspaceActor, workspaceId: string, briefId: string, input: unknown): Promise<BriefIssueRecord> {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:work", async (transaction, access) => {
        await readBrief(transaction, access, actor, briefId);
        const data = fields(input, ["requestKey", "rangeItemId", "kind", "title", "assigneeId", "nextAction", "expectedEvidence"]);
        if (typeof data.requestKey !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.requestKey)) throw new WorkspaceAccessError(400, "Provide a valid issue request key.");
        const existing = await transaction.briefIssue.findUnique({ where: { briefId_requestKey: { briefId, requestKey: data.requestKey } }, select: { id: true } });
        if (existing) return readIssue(transaction, access, briefId, existing.id);
        if (!(BRIEF_ISSUE_KINDS as readonly unknown[]).includes(data.kind)) throw new WorkspaceAccessError(400, "Choose an asset, right or decision issue.");
        const rangeItemId = optionalText(data.rangeItemId, "Range item ID", 200);
        if (rangeItemId && !await transaction.briefRangeItem.findFirst({ where: { id: rangeItemId, briefId, workspaceId }, select: { id: true } })) throw new WorkspaceAccessError(404, "Range item not found in this brief.");
        const at = now();
        const issue = await transaction.briefIssue.create({ data: { briefId, workspaceId, requestKey: data.requestKey, rangeItemId, kind: data.kind as string,
          title: text(data.title, "Issue title", 200), assigneeId: await eligibleAssignee(transaction, access, data.assigneeId), nextAction: text(data.nextAction, "Next action", 2000), expectedEvidence: text(data.expectedEvidence, "Expected evidence", 2000), createdAt: at, updatedAt: at }, select: { id: true } });
        await event(transaction, briefId, await getVerifiedWorkspaceActor(transaction, actor), "issue_created", { issueId: issue.id, rangeItemId }, at);
        return linkTask(transaction, access, actor, briefId, issue.id, false);
      });
    },
    updateIssue(actor: WorkspaceActor, workspaceId: string, briefId: string, issueId: string, input: unknown): Promise<BriefIssueRecord> {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:work", async (transaction, access) => {
        await readBrief(transaction, access, actor, briefId);
        const data = fields(input, ["version", "assigneeId", "status", "nextAction", "evidence"]);
        const issue = await transaction.briefIssue.findFirst({ where: { id: issueId, briefId, workspaceId } });
        if (!issue) throw new WorkspaceAccessError(404, "Brief issue not found.");
        if (issue.taskId) throw new WorkspaceAccessError(409, "Update this linked work item through its existing task page.");
        if (typeof data.status !== "string" || !(TASK_STATUSES as readonly string[]).includes(data.status)) throw new WorkspaceAccessError(400, "Choose a valid work status.");
        const action = text(data.nextAction, "Next action", 2000);
        if (issue.status === "completed" && data.status === "completed" && data.assigneeId === issue.assigneeId && action === issue.nextAction) return readIssue(transaction, access, briefId, issueId);
        if (integer(data.version, "issue version") !== issue.version) throw new WorkspaceAccessError(409, "This issue changed. Refresh before updating it.");
        if (issue.status === "completed" && data.status === "completed") throw new WorkspaceAccessError(409, "Reopen this issue before changing its work details.");
        const assigneeId = await eligibleAssignee(transaction, access, data.assigneeId);
        const evidence = data.status === "completed" ? text(data.evidence, "Completion evidence") : null;
        if (issue.status === data.status && issue.assigneeId === assigneeId && issue.nextAction === action) return readIssue(transaction, access, briefId, issueId);
        const at = now(); const person = await getVerifiedWorkspaceActor(transaction, actor);
        await transaction.briefIssue.update({ where: { id: issueId }, data: { assigneeId, status: data.status, nextAction: action, version: { increment: 1 }, updatedAt: at } });
        if (evidence !== null) await transaction.briefIssueCompletion.create({ data: { issueId, issueVersion: issue.version + 1, evidence, actorId: person.id, actorName: person.name, createdAt: at } });
        await event(transaction, briefId, person, "issue_updated", { issueId, from: issue.status, to: data.status, assigneeId }, at);
        return readIssue(transaction, access, briefId, issueId);
      });
    },
    linkIssueTask(actor: WorkspaceActor, workspaceId: string, briefId: string, issueId: string): Promise<BriefIssueRecord> {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:work", async (transaction, access) => {
        await readBrief(transaction, access, actor, briefId);
        return linkTask(transaction, access, actor, briefId, issueId, true);
      });
    },
    submit(actor: WorkspaceActor, workspaceId: string, briefId: string, input: unknown): Promise<BriefReviewVersion> {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:submit", async (transaction, access) => {
        const brief = await readBrief(transaction, access, actor, briefId); const data = fields(input, ["editRevision", "reviewerId", "scope", "changeSummary"]); checkRevision(brief, data.editRevision);
        const scope = text(data.scope, "Review scope"); const changeSummary = text(data.changeSummary, "Change summary");
        const reviewerId = data.reviewerId === null || data.reviewerId === undefined || data.reviewerId === "" ? access.ownerId : data.reviewerId;
        const existing = await transaction.briefVersion.findUnique({ where: { briefId_sourceRevision: { briefId, sourceRevision: brief.editRevision } }, include: versionInclude });
        if (existing) {
          if (existing.status === "pending" && existing.scope === scope && existing.changeSummary === changeSummary && existing.reviewerId === reviewerId) return versionRecord(existing, access);
          throw new WorkspaceAccessError(409, "This working revision already has a review. Make a material creative edit before submitting another version.");
        }
        const reviewer = await chooseReviewer(transaction, access, reviewerId);
        const snapshot = await material(transaction, access, brief);
        if (!Object.values(snapshot.content).some((value) => value !== null) && !snapshot.rangeItems.length) throw new WorkspaceAccessError(400, "Add meaningful brief content or a proposed range item before requesting review.");
        const latest = await transaction.briefVersion.findFirst({ where: { briefId }, orderBy: { version: "desc" }, select: { version: true, snapshot: true } });
        const previous = latest ? cloneJson<BriefSnapshot>(latest.snapshot) : null;
        const changes: BriefReviewVersion["changesSincePrevious"] = [];
        const compare = (field: string, before: string, after: string) => { if (before !== after) changes.push({ field, before, after }); };
        compare("title", previous?.title ?? "Not set", snapshot.title);
        for (const key of Object.keys(snapshot.content) as (keyof BriefContent)[]) compare(key, previous?.content[key] ?? "Not set", snapshot.content[key] ?? "Not set");
        const rangeSummary = (items: BriefRange[]) => items.length ? items.map((item) => [
          item.title, `Description: ${item.description ?? "Not set"}`, `Launch priority: ${item.launchPriority ?? "Not set"}`,
          `Formats: ${item.formats ?? "Not set"}`, `Variants: ${item.variants ?? "Not set"}`, `Rationale: ${item.rationale ?? "Not set"}`,
          `Sales channels: ${item.salesChannels ?? "Inherit brief"}`, `Delivery countries: ${item.deliveryCountries ?? "Inherit brief"}`,
          `Linked draft: ${item.listing?.title ?? (item.listingId ? "Unavailable linked draft" : "Not linked")}`,
        ].join(" — ")).join("; ") : "No proposed range items";
        const findingsSummary = (items: BriefFindingRecord[]) => items.length ? items.map((item) => [
          `${item.type}: ${item.statement}`, `Basis: ${item.basis}`, `Source: ${item.source ?? "Not set"}`, `URL: ${item.url ?? "Not set"}`,
        ].join(" — ")).join("; ") : "No recorded research";
        const checksSummary = (items: BriefCheckRecord[]) => items.length ? items.map((item) => [
          `${item.kind}: ${item.value}`, `Result: ${item.result}`, `Source: ${item.source ?? "Not set"}`, `URL: ${item.url ?? "Not set"}`,
          `Checked by: ${item.checkedByName}`, `Checked at: ${new Date(item.checkedAt).toISOString()}`,
        ].join(" — ")).join("; ") : "No recorded checks";
        const previousRangeSummary = rangeSummary(previous?.rangeItems ?? []);
        const currentRangeSummary = rangeSummary(snapshot.rangeItems);
        const linkedDraftChanged = snapshot.rangeItems.some((item) => {
          const earlier = previous?.rangeItems.find((candidate) => candidate.id === item.id);
          return earlier && earlier.listingId !== item.listingId;
        });
        compare("Opening range", previousRangeSummary, currentRangeSummary + (linkedDraftChanged && previousRangeSummary === currentRangeSummary ? " (Linked draft changed to a different record)" : ""));
        compare("Research", findingsSummary(previous?.findings ?? []), findingsSummary(snapshot.findings));
        compare("Name and handle checks", checksSummary(previous?.nameChecks ?? []), checksSummary(snapshot.nameChecks));
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const row = await transaction.briefVersion.create({ data: { briefId, workspaceId, version: (latest?.version ?? 0) + 1, sourceRevision: brief.editRevision, scope, changeSummary,
          snapshot: cloneJson<Prisma.InputJsonObject>(snapshot), changesSincePrevious: cloneJson<Prisma.InputJsonValue>(changes), reviewerId: reviewer.id, reviewerName: reviewer.name,
          authorizedById: reviewer.role === "reviewer" ? person.id : null, authorizedAt: reviewer.role === "reviewer" ? at : null,
          submittedById: person.id, submittedByName: person.name, submittedAt: at }, include: versionInclude });
        await event(transaction, briefId, person, "submitted", { sourceRevision: brief.editRevision, reviewerId: reviewer.id, scope }, at, row.version);
        return versionRecord(row, access);
      });
    },
    authorizeReviewer(actor: WorkspaceActor, workspaceId: string, briefId: string, input: unknown): Promise<BriefReviewVersion> {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:authorize", async (transaction, access) => {
        const brief = await readBrief(transaction, access, actor, briefId); const data = fields(input, ["version", "reviewerId"]); const version = integer(data.version, "brief version");
        const row = await transaction.briefVersion.findUnique({ where: { briefId_version: { briefId, version } }, include: versionInclude });
        if (!row || row.status !== "pending" || row.sourceRevision !== brief.editRevision) throw new WorkspaceAccessError(409, "Only the current pending creative revision can have its reviewer changed.");
        if (typeof data.reviewerId !== "string" || !data.reviewerId) throw new WorkspaceAccessError(400, "Choose the named reviewer for this version.");
        const reviewer = await chooseReviewer(transaction, access, data.reviewerId);
        if (row.reviewerId === reviewer.id && (reviewer.role === "owner" || row.authorizedById === access.ownerId)) return versionRecord(row, access);
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const updated = await transaction.briefVersion.update({ where: { briefId_version: { briefId, version } }, data: { reviewerId: reviewer.id, reviewerName: reviewer.name, authorizedById: reviewer.role === "reviewer" ? person.id : null, authorizedAt: reviewer.role === "reviewer" ? at : null }, include: versionInclude });
        await event(transaction, briefId, person, "reviewer_authorized", { from: row.reviewerId, to: reviewer.id }, at, version);
        return versionRecord(updated, access);
      });
    },
    decide(actor: WorkspaceActor, workspaceId: string, briefId: string, input: unknown): Promise<BriefReviewVersion> {
      return withWorkspaceAccess(database, actor, workspaceId, "briefs:read", async (transaction, access) => {
        const brief = await readBrief(transaction, access, actor, briefId); const data = fields(input, ["version", "decision", "comments"]); const version = integer(data.version, "brief version");
        const row = await transaction.briefVersion.findUnique({ where: { briefId_version: { briefId, version } }, include: versionInclude });
        if (!row) throw new WorkspaceAccessError(404, "Brief version not found.");
        const authority = row.reviewerId === actor.id && ((access.role === "owner" && actor.id === access.ownerId) || (access.role === "reviewer" && row.authorizedById === access.ownerId && row.authorizedAt));
        if (!authority) throw new WorkspaceAccessError(403, "Only the named, currently authorised reviewer can decide this version.");
        if (row.sourceRevision !== brief.editRevision) throw new WorkspaceAccessError(409, `The creative brief changed. Current revision: ${brief.editRevision}. Review a fresh submitted version.`);
        if (data.decision !== "accepted" && data.decision !== "changes_requested") throw new WorkspaceAccessError(400, "Accept this scope or request changes.");
        if (row.status === data.decision && row.decision?.decision === data.decision) return versionRecord(row, access);
        if (row.status !== "pending") throw new WorkspaceAccessError(409, "This version already has an outcome.");
        const comments = data.decision === "changes_requested" ? text(data.comments, "Requested changes") : optionalText(data.comments, "Acceptance comments") ?? "";
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        await transaction.briefDecision.create({ data: { briefId, version, decision: data.decision, actorId: person.id, actorName: person.name, comments, createdAt: at } });
        const updated = await transaction.briefVersion.update({ where: { briefId_version: { briefId, version } }, data: { status: data.decision }, include: versionInclude });
        if (data.decision === "accepted") await transaction.brandBrief.update({ where: { id: briefId }, data: { currentAcceptedVersion: version } });
        await event(transaction, briefId, person, data.decision, {}, at, version);
        return versionRecord(updated, access);
      });
    },
  };
}
