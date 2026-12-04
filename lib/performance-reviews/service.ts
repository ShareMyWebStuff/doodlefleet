import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { requireServicePlanAccess, ServicePlanError } from "@/lib/service-plans/access";
import { accessibleTransactionShops, getTransactionAccess } from "@/lib/transactions/access";
import { TRANSACTION_REPORT_TIME_ZONE } from "@/lib/transactions/report-policy";
import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { performancePeople, withPerformanceScope, type PerformanceAccess } from "./access";
import { readPerformanceMetrics } from "./metrics";
import { performanceMonth, type PerformanceMetrics } from "./policy";
import { PerformanceReviewError, RENEWAL_DECISIONS, REVIEW_ACTION_STATUSES, type PerformanceReviewDetail, type PerformanceReviewList, type PerformanceReviewOptions, type PerformanceReviewRecord, type PerformanceReviewSnapshot, type PerformanceReviewVersion, type ReviewAction, type ReviewAgreement, type ReviewCommentary } from "./workflow-policy";

const include = { shop: { select: { name: true } }, actions: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] }, versions: { select: { id: true, number: true, draftRevision: true, sourceCutoff: true, fingerprint: true, sharedAt: true, sharedByName: true }, orderBy: { number: "desc" as const } } };
type StoredReview = Prisma.PerformanceReviewGetPayload<{ include: typeof include }>;
type StoredAction = StoredReview["actions"][number];
type ReviewRecordInput = Pick<StoredReview, "id" | "workspaceId" | "shopId" | "shop" | "month" | "currency" | "timeZone" | "sourceCutoff" | "revision" | "fingerprint" | "createdAt" | "updatedAt" | "updatedByName" | "lastSharedVersion">;
const listSelect = { id: true, workspaceId: true, shopId: true, shop: { select: { name: true } }, month: true, currency: true, timeZone: true, sourceCutoff: true, revision: true, fingerprint: true, createdAt: true, updatedAt: true, updatedByName: true, lastSharedVersion: true, actions: { select: { status: true } } } as const;
const emptyCommentary: ReviewCommentary = { rangeReview: "", retentionReview: "", renewalDecision: "not_recorded", renewalNotes: "" };
function fields(value: unknown, allowed: readonly string[]) { if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw new PerformanceReviewError("form", "Provide only the supported monthly review fields."); return value as Record<string, unknown>; }
function text(value: unknown, field: string, maximum = 4000, optional = false) { if (typeof value !== "string") throw new PerformanceReviewError(field, `Provide ${field}.`); const parsed = value.trim().normalize("NFC"); if (!optional && !parsed || parsed.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(parsed)) throw new PerformanceReviewError(field, `Use ${optional ? "up to" : "between one and"} ${maximum} characters for ${field}.`); return parsed; }
function uuid(value: unknown, field: string) { const parsed = text(value, field, 36); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(parsed)) throw new PerformanceReviewError(field, `Choose a valid ${field}.`); return parsed; }
function revision(value: unknown) { if (!Number.isSafeInteger(value) || Number(value) < 1) throw new PerformanceReviewError("expectedRevision", "Reopen a saved monthly review revision before changing it."); return Number(value); }
function date(value: unknown, at: Date) { if (value === undefined || value === "") return new Date(at); if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)) throw new PerformanceReviewError("cutoff", "Choose a complete source cut-off timestamp with its UTC offset."); const parsed = new Date(value); if (!Number.isFinite(parsed.getTime()) || parsed > at) throw new PerformanceReviewError("cutoff", "The source cut-off must be a real time no later than the current server time."); return parsed; }
function dueDate(value: unknown) { const parsed = text(value, "dueDate", 10); if (!/^[1-9]\d{3}-\d{2}-\d{2}$/u.test(parsed)) throw new PerformanceReviewError("dueDate", "Choose an action due date in YYYY-MM-DD format."); const at = new Date(parsed + "T00:00:00.000Z"); if (!Number.isFinite(at.getTime()) || at.toISOString().slice(0, 10) !== parsed) throw new PerformanceReviewError("dueDate", "Choose an existing calendar due date."); return parsed; }
function currency(value: unknown) { if (value === undefined || value === "") return ""; const parsed = text(value, "currency", 3).toUpperCase(); if (!/^[A-Z]{3}$/u.test(parsed)) throw new PerformanceReviewError("currency", "Choose a three-letter currency code or all currencies."); return parsed; }
function canonical(value: unknown): unknown { if (value instanceof Date) return value.toISOString(); if (Array.isArray(value)) return value.map(canonical); if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => [key, canonical(entry)])); return value; }
function hash(value: unknown) { return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex"); }
function json(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }
function commentary(value: unknown): ReviewCommentary { const input = fields(value, ["rangeReview", "retentionReview", "renewalDecision", "renewalNotes"]); if (!(RENEWAL_DECISIONS as readonly unknown[]).includes(input.renewalDecision)) throw new PerformanceReviewError("renewalDecision", "Record whether renewal is undecided, renewed, adjusted, paused or ended."); return { rangeReview: text(input.rangeReview, "rangeReview", 8000, true), retentionReview: text(input.retentionReview, "retentionReview", 8000, true), renewalDecision: input.renewalDecision as ReviewCommentary["renewalDecision"], renewalNotes: text(input.renewalNotes, "renewalNotes", 8000, true) }; }
function actionRecord(row: StoredAction, active: Set<string>): ReviewAction { return { id: row.id, description: row.description, ownerId: row.ownerId, ownerName: row.ownerName, ownerActive: active.has(row.ownerId), dueDate: row.dueDate.toISOString().slice(0, 10), status: row.status as ReviewAction["status"], createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), completedAt: row.completedAt?.toISOString() ?? null, completedByName: row.completedByName }; }
function reviewRecord(row: ReviewRecordInput): PerformanceReviewRecord { return { id: row.id, workspaceId: row.workspaceId, shopId: row.shopId, shopName: row.shop.name, month: row.month, currency: row.currency, timeZone: row.timeZone, cutoff: row.sourceCutoff.toISOString(), revision: row.revision, fingerprint: row.fingerprint, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), updatedByName: row.updatedByName, lastSharedVersion: row.lastSharedVersion }; }
function content(snapshot: PerformanceReviewSnapshot) { const { review, metrics, commentary, agreements } = snapshot; return { workspaceId: review.workspaceId, shopId: review.shopId, month: review.month, currency: review.currency, timeZone: review.timeZone, cutoff: review.cutoff, metrics, commentary, agreements: agreements.map((agreement) => ({ engagementId: agreement.engagementId, version: agreement.version, acceptedAt: agreement.acceptedAt, href: agreement.href })), actions: snapshot.actions.map((action) => ({ id: action.id, description: action.description, ownerId: action.ownerId, ownerName: action.ownerName, dueDate: action.dueDate, status: action.status, createdAt: action.createdAt, updatedAt: action.updatedAt, completedAt: action.completedAt, completedByName: action.completedByName })) }; }
function versionRecord(workspaceId: string, reviewId: string, row: StoredReview["versions"][number]): PerformanceReviewVersion { return { number: row.number, draftRevision: row.draftRevision, cutoff: row.sourceCutoff.toISOString(), fingerprint: row.fingerprint, sharedAt: row.sharedAt.toISOString(), sharedByName: row.sharedByName, href: `/workspaces/${workspaceId}/performance-reviews/${reviewId}/versions/${row.number}` }; }

export function createPerformanceReviewService(configuration: { database: PrismaClient; now?: () => Date }) {
  const { database } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new PerformanceReviewError("time", "Use a valid server timestamp."); return at; }
  async function selected(tx: Prisma.TransactionClient, workspaceId: string, reviewId: string): Promise<StoredReview> { const row = await tx.performanceReview.findFirst({ where: { id: uuid(reviewId, "reviewId"), workspaceId }, include }); if (!row) throw new WorkspaceAccessError(404, "Monthly review not found in this workspace."); return row; }
  async function agreements(tx: Prisma.TransactionClient, workspaceId: string, ownerId: string, cutoff: Date): Promise<ReviewAgreement[]> {
    const engagements = await tx.serviceEngagement.findMany({ where: { workspaceId, merchantUserId: ownerId, invitation: { is: { acceptedById: ownerId, acceptedAt: { not: null, lte: cutoff } } } }, select: { id: true, servicePlan: { select: { versions: { where: { status: "accepted", decision: { is: { decision: "accepted", createdAt: { lte: cutoff } } } }, select: { version: true, decision: { select: { createdAt: true } } }, orderBy: { version: "desc" }, take: 1 } } } }, orderBy: { id: "asc" } });
    return engagements.flatMap((engagement) => { const current = engagement.servicePlan?.versions[0]; return current?.decision ? [{ engagementId: engagement.id, version: current.version, acceptedAt: current.decision.createdAt.toISOString(), href: `/work/service-plan/${engagement.id}?version=${current.version}` }] : []; });
  }
  async function projectAgreements(tx: Prisma.TransactionClient, actor: WorkspaceActor, references: ReviewAgreement[]) {
    const projected: ReviewAgreement[] = [];
    for (const reference of references) {
      let canOpen = false;
      try { await requireServicePlanAccess(tx, actor, reference.engagementId); canOpen = true; }
      catch (error) { if (!(error instanceof ServicePlanError) || error.status !== 403) throw error; }
      projected.push({ ...reference, canOpen });
    }
    return projected;
  }
  async function snapshot(tx: Prisma.TransactionClient, scope: PerformanceAccess, row: StoredReview, at: Date): Promise<{ saved: PerformanceReviewSnapshot; people: Awaited<ReturnType<typeof performancePeople>> }> {
    const people = await performancePeople(tx, scope, [row.shopId], at), saved = { review: reviewRecord(row), metrics: row.metrics as unknown as PerformanceMetrics, commentary: row.commentary as unknown as ReviewCommentary, agreements: row.agreements as unknown as ReviewAgreement[], actions: row.actions.map((action) => actionRecord(action, new Set(people.map((person) => person.id)))) };
    if (hash(content(saved)) !== row.fingerprint || saved.metrics.workspaceId !== row.workspaceId || saved.metrics.shop.id !== row.shopId || saved.metrics.month !== row.month || saved.metrics.cutoff !== row.sourceCutoff.toISOString()) throw new WorkspaceAccessError(503, "This monthly review failed its saved integrity check.");
    return { saved, people };
  }
  async function detail(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, reviewId: string, at: Date, version?: number): Promise<PerformanceReviewDetail> {
    const row = await selected(tx, workspaceId, reviewId), scope = await getTransactionAccess(tx, actor, workspaceId, row.shopId, at), { saved, people } = await snapshot(tx, scope, row, at), versions = row.versions.map((entry) => versionRecord(workspaceId, reviewId, entry));
    const history = version === undefined ? null : row.versions.find((entry) => entry.number === version);
    if (version !== undefined && !history) throw new WorkspaceAccessError(404, "Shared monthly report version not found.");
    const historicalRow = history ? await tx.performanceReviewVersion.findFirst({ where: { id: history.id, workspaceId, reviewId: row.id }, select: { snapshot: true } }) : null;
    const historical = historicalRow ? historicalRow.snapshot as unknown as PerformanceReviewSnapshot : null;
    if (history && (!historical || hash(content(historical)) !== history.fingerprint || historical.review.id !== row.id || historical.review.workspaceId !== workspaceId || historical.review.shopId !== row.shopId || historical.review.revision !== history.draftRevision || historical.review.cutoff !== history.sourceCutoff.toISOString())) throw new WorkspaceAccessError(503, "This shared monthly report failed its saved integrity check.");
    saved.agreements = await projectAgreements(tx, scope.actor, saved.agreements);
    const visibleHistorical = historical ? { ...historical, agreements: await projectAgreements(tx, scope.actor, historical.agreements) } : null;
    return { ...saved, access: scope.access, people, versions, selectedVersion: history && visibleHistorical ? { ...versionRecord(workspaceId, reviewId, history), snapshot: visibleHistorical } : null, permissions: { canEdit: true, canRefresh: true, canShare: true } };
  }
  async function retry(tx: Prisma.TransactionClient, workspaceId: string, requestKey: string, action: string, fingerprint: string, actor: WorkspaceActor) {
    const prior = await tx.performanceReviewEvent.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
    if (prior && (prior.actorId !== actor.id || prior.action !== action || prior.requestFingerprint !== fingerprint)) throw new PerformanceReviewError("requestKey", "This retry belongs to another exact monthly review operation.", 409);
    return prior;
  }
  async function event(tx: Prisma.TransactionClient, scope: PerformanceAccess, row: StoredReview, action: string, requestKey: string, requestFingerprint: string, at: Date, details: unknown = {}) {
    await tx.performanceReviewEvent.create({ data: { workspaceId: row.workspaceId, reviewId: row.id, action, revision: row.revision, requestKey, requestFingerprint, fingerprint: row.fingerprint, actorId: scope.actor.id, actorName: scope.actor.name, details: json(details), createdAt: at } });
    await appendGovernanceAudit(tx, { workspaceId: row.workspaceId, actor: scope.actor, action: `performance_${action}`, subjectType: "performance_review", subjectId: row.id, version: String(row.revision), outcome: "confirmed", at, requestKey });
  }
  function current(row: StoredReview, expected: number) { if (row.revision !== expected) throw new PerformanceReviewError("expectedRevision", "This monthly review changed in another tab. Reopen its latest figures and commentary before saving or sharing.", 409); }
  return {
    options(actor: WorkspaceActor, workspaceId: string): Promise<PerformanceReviewOptions> { const at = now(); return withPerformanceScope(database, actor, workspaceId, at, async (tx) => { const scope = await accessibleTransactionShops(tx, actor, workspaceId, at); const first = scope.shops[0]; const people = first ? await performancePeople(tx, await getTransactionAccess(tx, actor, workspaceId, first.id, at), scope.shops.map((shop) => shop.id), at) : [{ id: scope.actor.id, name: scope.actor.name, role: "owner" as const }]; return { access: scope.access, shops: scope.shops, people, timeZone: TRANSACTION_REPORT_TIME_ZONE }; }); },
    list(actor: WorkspaceActor, workspaceId: string, value: unknown = {}): Promise<PerformanceReviewList> { const input = fields(value, ["shopId", "month"]), shopId = input.shopId ? text(input.shopId, "shopId", 200) : null, month = input.month ? performanceMonth(input.month) : null, at = now(); return withPerformanceScope(database, actor, workspaceId, at, async (tx) => { const scope = await accessibleTransactionShops(tx, actor, workspaceId, at); if (shopId && !scope.shops.some((shop) => shop.id === shopId)) throw new WorkspaceAccessError(403, "This shop's performance reviews are unavailable."); const rows = await tx.performanceReview.findMany({ where: { workspaceId, shopId: shopId ?? { in: scope.shops.map((shop) => shop.id) }, ...(month ? { month } : {}) }, select: listSelect, orderBy: [{ month: "desc" }, { updatedAt: "desc" }, { id: "asc" }], take: 200 }); return { access: scope.access, shops: scope.shops, reviews: rows.map((row) => ({ ...reviewRecord(row), outstandingActions: row.actions.filter((action) => action.status !== "completed").length, href: `/workspaces/${workspaceId}/performance-reviews/${row.id}` })) }; }); },
    create(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<PerformanceReviewDetail> {
      const input = fields(value, ["shopId", "month", "currency", "cutoff", "requestKey"]), shopId = text(input.shopId, "shopId", 200), month = performanceMonth(input.month), chosenCurrency = currency(input.currency), requestKey = uuid(input.requestKey, "requestKey"), at = now(), cutoff = date(input.cutoff, at), requestFingerprint = hash({ shopId, month, currency: chosenCurrency, cutoff: input.cutoff ?? null });
      return withPerformanceScope(database, actor, workspaceId, at, async (tx) => {
        const scope = await getTransactionAccess(tx, actor, workspaceId, shopId, at), prior = await retry(tx, workspaceId, requestKey, "created", requestFingerprint, actor);
        if (prior) return detail(tx, actor, workspaceId, prior.reviewId, at);
        let row = await tx.performanceReview.findUnique({ where: { workspaceId_shopId_month_currency: { workspaceId, shopId, month, currency: chosenCurrency } }, include });
        if (!row) {
          const metrics = await readPerformanceMetrics(tx, actor, workspaceId, { shopId, month, currency: chosenCurrency || undefined, cutoff }, at), refs = await agreements(tx, workspaceId, scope.access.ownerId, cutoff), id = randomUUID();
          const empty = { review: { id, workspaceId, shopId, shopName: scope.shop.name, month, currency: chosenCurrency, timeZone: TRANSACTION_REPORT_TIME_ZONE, cutoff: cutoff.toISOString(), revision: 1, fingerprint: "", createdAt: at.toISOString(), updatedAt: at.toISOString(), updatedByName: scope.actor.name, lastSharedVersion: 0 }, metrics, commentary: emptyCommentary, actions: [], agreements: refs };
          row = await tx.performanceReview.create({ data: { id, workspaceId, shopId, month, currency: chosenCurrency, timeZone: TRANSACTION_REPORT_TIME_ZONE, sourceCutoff: cutoff, metrics: json(metrics), commentary: json(emptyCommentary), agreements: json(refs), fingerprint: hash(content(empty)), createdById: scope.actor.id, createdByName: scope.actor.name, updatedById: scope.actor.id, updatedByName: scope.actor.name, createdAt: at, updatedAt: at }, include });
        }
        await event(tx, scope, row, "created", requestKey, requestFingerprint, at);
        return detail(tx, actor, workspaceId, row.id, at);
      });
    },
    get(actor: WorkspaceActor, workspaceId: string, reviewId: string, lookup: { version?: number } = {}): Promise<PerformanceReviewDetail> { const at = now(); if (lookup.version !== undefined && (!Number.isSafeInteger(lookup.version) || lookup.version < 1)) throw new PerformanceReviewError("version", "Choose a saved shared report version."); return withPerformanceScope(database, actor, workspaceId, at, (tx) => detail(tx, actor, workspaceId, reviewId, at, lookup.version)); },
    version(actor: WorkspaceActor, workspaceId: string, reviewId: string, version: number): Promise<PerformanceReviewDetail> { const at = now(); if (!Number.isSafeInteger(version) || version < 1) throw new PerformanceReviewError("version", "Choose a saved shared report version."); return withPerformanceScope(database, actor, workspaceId, at, (tx) => detail(tx, actor, workspaceId, reviewId, at, version)); },
    save(actor: WorkspaceActor, workspaceId: string, reviewId: string, value: unknown): Promise<PerformanceReviewDetail> {
      const input = fields(value, ["expectedRevision", "commentary", "actions", "requestKey"]), expected = revision(input.expectedRevision), notes = commentary(input.commentary), requestKey = uuid(input.requestKey, "requestKey"), at = now();
      if (!Array.isArray(input.actions) || input.actions.length > 100) throw new PerformanceReviewError("actions", "Save up to 100 named review actions at a time.");
      const actions = input.actions.map((value) => { const action = fields(value, ["id", "description", "ownerId", "dueDate", "status"]); if (!(REVIEW_ACTION_STATUSES as readonly unknown[]).includes(action.status)) throw new PerformanceReviewError("status", "Choose Open, In progress or Completed for the action."); return { id: action.id ? uuid(action.id, "actionId") : null, description: text(action.description, "description", 2000), ownerId: text(action.ownerId, "ownerId", 200), dueDate: dueDate(action.dueDate), status: action.status as ReviewAction["status"] }; });
      const ids = actions.flatMap((action) => action.id ? [action.id] : []); if (new Set(ids).size !== ids.length) throw new PerformanceReviewError("actions", "Each review action may be submitted only once.");
      const requestFingerprint = hash({ reviewId, expected, notes, actions });
      return withPerformanceScope(database, actor, workspaceId, at, async (tx) => {
        let row = await selected(tx, workspaceId, reviewId); const scope = await getTransactionAccess(tx, actor, workspaceId, row.shopId, at), prior = await retry(tx, workspaceId, requestKey, "saved", requestFingerprint, actor); if (prior) return detail(tx, actor, workspaceId, row.id, at); current(row, expected);
        const people = await performancePeople(tx, scope, [row.shopId], at), members = new Map(people.map((person) => [person.id, person])), present = new Map(row.actions.map((action) => [action.id, action]));
        let changed = hash(notes) !== hash(row.commentary);
        for (const action of actions) {
          const previous = action.id ? present.get(action.id) : undefined;
          if (action.id && !previous && await tx.performanceReviewAction.findUnique({ where: { id: action.id }, select: { id: true } })) throw new WorkspaceAccessError(404, "Review action not found in this monthly review.");
          const person = members.get(action.ownerId);
          if (!person && (!previous || previous.ownerId !== action.ownerId)) throw new PerformanceReviewError("ownerId", "Assign the action to this merchant or an active Operator with this shop's finance grant.", 403);
          const same = previous && previous.description === action.description && previous.ownerId === action.ownerId && previous.dueDate.toISOString().slice(0, 10) === action.dueDate && previous.status === action.status;
          if (same) continue;
          changed = true;
          const completed = action.status === "completed" ? previous?.status === "completed" ? { completedAt: previous.completedAt, completedById: previous.completedById, completedByName: previous.completedByName } : { completedAt: at, completedById: scope.actor.id, completedByName: scope.actor.name } : { completedAt: null, completedById: null, completedByName: null };
          const data = { description: action.description, ownerId: action.ownerId, ownerName: person?.name ?? previous!.ownerName, dueDate: new Date(action.dueDate + "T00:00:00.000Z"), status: action.status, updatedById: scope.actor.id, updatedByName: scope.actor.name, updatedAt: at, ...completed };
          if (previous) await tx.performanceReviewAction.update({ where: { id: previous.id }, data });
          else await tx.performanceReviewAction.create({ data: { id: action.id ?? randomUUID(), workspaceId, reviewId: row.id, createdById: scope.actor.id, createdByName: scope.actor.name, createdAt: at, ...data } });
        }
        if (changed) {
          const changedRow = await selected(tx, workspaceId, row.id), saved: PerformanceReviewSnapshot = { review: reviewRecord(changedRow), metrics: row.metrics as unknown as PerformanceMetrics, commentary: notes, agreements: row.agreements as unknown as ReviewAgreement[], actions: changedRow.actions.map((action) => actionRecord(action, new Set(people.map((person) => person.id)))) };
          row = await tx.performanceReview.update({ where: { id: row.id }, data: { revision: row.revision + 1, commentary: json(notes), fingerprint: hash(content(saved)), updatedById: scope.actor.id, updatedByName: scope.actor.name, updatedAt: at }, include });
        }
        await event(tx, scope, row, "saved", requestKey, requestFingerprint, at, { commentary: notes, actions: row.actions.map((action) => ({ id: action.id, description: action.description, ownerId: action.ownerId, dueDate: action.dueDate.toISOString().slice(0, 10), status: action.status })) });
        return detail(tx, actor, workspaceId, row.id, at);
      });
    },
    refresh(actor: WorkspaceActor, workspaceId: string, reviewId: string, value: unknown): Promise<PerformanceReviewDetail> {
      const input = fields(value, ["expectedRevision", "cutoff", "requestKey"]), expected = revision(input.expectedRevision), requestKey = uuid(input.requestKey, "requestKey"), at = now(), cutoff = date(input.cutoff, at), requestFingerprint = hash({ reviewId, expected, cutoff: input.cutoff ?? null });
      return withPerformanceScope(database, actor, workspaceId, at, async (tx) => {
        let row = await selected(tx, workspaceId, reviewId); const scope = await getTransactionAccess(tx, actor, workspaceId, row.shopId, at), prior = await retry(tx, workspaceId, requestKey, "refreshed", requestFingerprint, actor); if (prior) return detail(tx, actor, workspaceId, row.id, at); current(row, expected);
        if (cutoff <= row.sourceCutoff) throw new PerformanceReviewError("cutoff", "Choose a source cut-off later than the saved figures, or reopen their current snapshot.", 409);
        const metrics = await readPerformanceMetrics(tx, actor, workspaceId, { shopId: row.shopId, month: row.month, currency: row.currency || undefined, cutoff }, at), refs = await agreements(tx, workspaceId, scope.access.ownerId, cutoff), { saved } = await snapshot(tx, scope, row, at);
        saved.review.cutoff = cutoff.toISOString(); saved.metrics = metrics; saved.agreements = refs;
        row = await tx.performanceReview.update({ where: { id: row.id }, data: { revision: row.revision + 1, sourceCutoff: cutoff, metrics: json(metrics), agreements: json(refs), fingerprint: hash(content(saved)), updatedById: scope.actor.id, updatedByName: scope.actor.name, updatedAt: at }, include });
        await event(tx, scope, row, "refreshed", requestKey, requestFingerprint, at);
        return detail(tx, actor, workspaceId, row.id, at);
      });
    },
    share(actor: WorkspaceActor, workspaceId: string, reviewId: string, value: unknown): Promise<PerformanceReviewDetail> {
      const input = fields(value, ["expectedRevision", "fingerprint", "confirmed", "requestKey"]), expected = revision(input.expectedRevision), requestKey = uuid(input.requestKey, "requestKey"), at = now(); if (input.confirmed !== true) throw new PerformanceReviewError("confirmed", "Explicitly share the reviewed figures, commentary, actions and source cut-off."); const reviewedFingerprint = text(input.fingerprint, "fingerprint", 64), requestFingerprint = hash({ reviewId, expected, fingerprint: reviewedFingerprint });
      return withPerformanceScope(database, actor, workspaceId, at, async (tx) => {
        let row = await selected(tx, workspaceId, reviewId); const scope = await getTransactionAccess(tx, actor, workspaceId, row.shopId, at), prior = await retry(tx, workspaceId, requestKey, "shared", requestFingerprint, actor); if (prior) return detail(tx, actor, workspaceId, row.id, at); current(row, expected);
        if (reviewedFingerprint !== row.fingerprint) throw new PerformanceReviewError("fingerprint", "The reviewed figures or commentary changed. Reopen the latest monthly review before sharing.", 409);
        const existing = row.versions.find((version) => version.draftRevision === row.revision);
        if (!existing) {
          const number = row.lastSharedVersion + 1, { saved } = await snapshot(tx, scope, row, at); saved.review.lastSharedVersion = number;
          await tx.performanceReviewVersion.create({ data: { workspaceId, reviewId: row.id, number, draftRevision: row.revision, sourceCutoff: row.sourceCutoff, snapshot: json(saved), fingerprint: row.fingerprint, sharedById: scope.actor.id, sharedByName: scope.actor.name, sharedAt: at } });
          row = await tx.performanceReview.update({ where: { id: row.id }, data: { lastSharedVersion: number, updatedAt: at, updatedById: scope.actor.id, updatedByName: scope.actor.name }, include });
        }
        await event(tx, scope, row, "shared", requestKey, requestFingerprint, at, { number: existing?.number ?? row.lastSharedVersion });
        return detail(tx, actor, workspaceId, row.id, at);
      });
    },
  };
}
