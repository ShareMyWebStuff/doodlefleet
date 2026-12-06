import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient, OperationalAlert, OperationalAlertDelivery } from "@/generated/prisma/client";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { assertNotRestoreTarget } from "@/lib/restore/isolation";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, lockWorkspace, WorkspaceAccessError, type WorkspaceActor, type WorkspaceAccess } from "@/lib/workspaces/access";
import { assertAlertSourceAccess } from "./access";
import { collectAlertSources } from "./sources";
import { ALERT_LABELS, DELIVERY_OUTCOMES, OPERATIONAL_ALERT_TYPES, type AlertType, type OperationalAlertSource, type OperationalAlertRecord, type OperationalAlertDetail, type OperationalAlertList, type OperationalAlertPreferences, type OperationalNotificationAdapter } from "./policy";

type Tx = Prisma.TransactionClient;
const PAGE_SIZE = 20;
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
function fail(message: string, status = 400): never { throw new WorkspaceAccessError(status, message); }
function isType(value: unknown): value is AlertType { return OPERATIONAL_ALERT_TYPES.includes(value as AlertType); }
function source(row: OperationalAlert): OperationalAlertSource { const saved = row.source as unknown as OperationalAlertSource; return { ...saved, lastAttemptAt: saved.lastAttemptAt ? new Date(saved.lastAttemptAt) : null }; }
function uuid(value: unknown) { if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)) fail("Use a valid operational alert reference."); return value; }
function bounded(value: unknown, fallback: number, maximum: number) { const number = value === undefined ? fallback : Number(value); if (!Number.isSafeInteger(number) || number < 1 || number > maximum) fail("Choose a supported alert page or worker batch."); return number; }
function canIgnore(error: unknown) { return error instanceof WorkspaceAccessError && [403, 404, 409, 410].includes(error.status); }
function checkSource(item: OperationalAlertSource, wid: string) {
  if (!isType(item.type) || !item.sourceKey || item.sourceKey.length > 400 || !/^[A-Za-z0-9:_.-]+$/u.test(item.sourceKey) || !item.subjectId || item.subjectId.length > 200 || item.subjectType.length > 48 || (item.version?.length ?? 0) > 200 || !["open", "recovering", "resolved"].includes(item.state) || !item.href.startsWith(`/workspaces/${wid}/`) || item.href.startsWith("//") || item.actionLabel.length > 160) fail("An operational source supplied an unsupported safe reference.", 500);
}

export function createOperationalAlertService(configuration: { database: PrismaClient; notificationAdapter?: OperationalNotificationAdapter; now?: () => Date; baseURL?: string }) {
  const { database } = configuration;
  const now = () => { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) fail("Use a valid operational alert clock."); return at; };
  async function context(tx: Tx, wid: string, actorId?: string) {
    await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true),set_config('peppypress.alert_workspace',${wid},true),set_config('peppypress.alert_worker','on',true),set_config('peppypress.alert_actor',${actorId ?? ""},true)`;
  }
  async function available(tx: Tx) { const rows = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.operational_alerts') IS NOT NULL present`; return rows[0]?.present === true; }
  async function scoped<T>(actor: WorkspaceActor, wid: string, work: (tx: Tx, access: WorkspaceAccess, person: Awaited<ReturnType<typeof getVerifiedWorkspaceActor>>, at: Date) => Promise<T>) {
    return database.$transaction(async (tx) => {
      await lockWorkspace(tx, wid); const person = await getVerifiedWorkspaceActor(tx, actor), access = await getWorkspaceAccess(tx, person, wid);
      await context(tx, wid, person.id); return work(tx, access, person, now());
    }, { timeout: 60_000 });
  }
  async function recipient(tx: Tx, wid: string, row: OperationalAlert, recipientId: string) {
    const candidate = await tx.user.findUnique({ where: { id: recipientId } });
    if (!candidate) return null;
    try {
      const person = await getVerifiedWorkspaceActor(tx, candidate);
      await getWorkspaceAccess(tx, person, wid);
      const preference = await tx.operationalAlertPreference.findUnique({ where: { workspaceId_userId_type_channel: { workspaceId: wid, userId: recipientId, type: row.type, channel: "email" } } });
      if (!preference?.enabled || row.status !== "open") return null;
      const current = await assertAlertSourceAccess(tx, person, wid, source(row), now());
      if (current.state === "resolved" || current.sourceKey !== row.sourceKey) return null;
      return { person, current };
    } catch (error) { if (canIgnore(error)) return null; throw error; }
  }
  async function enqueue(tx: Tx, wid: string, row: OperationalAlert) {
    let queued = 0;
    const preferences = await tx.operationalAlertPreference.findMany({ where: { workspaceId: wid, type: row.type, channel: "email", enabled: true }, orderBy: { userId: "asc" } });
    for (const preference of preferences) {
      if (!await recipient(tx, wid, row, preference.userId)) continue;
      const existing = await tx.operationalAlertDelivery.findUnique({ where: { alertId_recipientId_channel: { alertId: row.id, recipientId: preference.userId, channel: "email" } } });
      if (!existing) { await tx.operationalAlertDelivery.create({ data: { workspaceId: wid, alertId: row.id, recipientId: preference.userId, channel: "email", createdAt: now() } }); queued++; }
    }
    return queued;
  }
  async function reconcileTx(tx: Tx, wid: string, at: Date) {
    await assertNotRestoreTarget(tx);
    if (!await available(tx)) return { opened: 0, resolved: 0, queued: 0 };
    const current = await collectAlertSources(tx, wid, at), previous = await tx.operationalAlert.findMany({ where: { workspaceId: wid, status: "open" }, orderBy: { id: "asc" } });
    const retained = new Map(previous.map((item) => [item.sourceKey, item])), seen = new Set<string>(), result = { opened: 0, resolved: 0, queued: 0 };
    for (const item of current) {
      checkSource(item, wid); if (seen.has(item.sourceKey)) fail("An operational source appeared more than once.", 500); seen.add(item.sourceKey);
      const existing = retained.get(item.sourceKey);
      if (item.state === "resolved") {
        if (existing) { await tx.operationalAlert.update({ where: { id: existing.id }, data: { status: "resolved", resolvedAt: at, lastSeenAt: at, source: json(item) } }); result.resolved++; }
        continue;
      }
      if (!existing && item.state === "recovering") continue;
      const row = existing
        ? await tx.operationalAlert.update({ where: { id: existing.id }, data: { source: json(item), sourceVersion: item.version, lastSeenAt: at } })
        : await tx.operationalAlert.create({ data: { workspaceId: wid, sourceKey: item.sourceKey, type: item.type, subjectType: item.subjectType, subjectId: item.subjectId, sourceVersion: item.version, source: json(item), openedAt: at, lastSeenAt: at } });
      if (!existing) result.opened++;
      result.queued += await enqueue(tx, wid, row);
    }
    // A deleted/replaced source is no longer an open issue. Its retained alert
    // cannot grant access to a record which no longer exists.
    for (const row of previous) if (!seen.has(row.sourceKey)) { await tx.operationalAlert.update({ where: { id: row.id }, data: { status: "resolved", resolvedAt: at, lastSeenAt: at, source: json({ ...source(row), state: "resolved" }) } }); result.resolved++; }
    await tx.$executeRaw`UPDATE workspaces SET operational_alerts_checked_at=${at} WHERE id=${wid}`;
    return result;
  }
  async function view(tx: Tx, actor: WorkspaceActor, wid: string, row: OperationalAlert): Promise<OperationalAlertRecord> {
    const current = await assertAlertSourceAccess(tx, actor, wid, source(row), now());
    const retained = row.status === "resolved" ? source(row) : current;
    const owner = retained.ownerId ? await tx.user.findUnique({ where: { id: retained.ownerId }, select: { name: true } }) : null;
    return { id: row.id, type: row.type as AlertType, status: row.status as "open" | "resolved", source: retained, openedAt: row.openedAt, lastSeenAt: row.lastSeenAt, resolvedAt: row.resolvedAt, ownerName: owner?.name ?? "Workspace owner", currentSourceHref: current.href, actionLabel: row.status === "resolved" ? "Open current source record" : current.actionLabel };
  }
  async function preferences(tx: Tx, access: WorkspaceAccess, userId: string): Promise<OperationalAlertPreferences> {
    const rows = await tx.operationalAlertPreference.findMany({ where: { workspaceId: access.id, userId, enabled: true, channel: "email" }, orderBy: { type: "asc" } });
    return { access, emailTypes: rows.map((row) => row.type as AlertType), supportedChannels: ["email"] };
  }
  async function deliveryView(tx: Tx, row: OperationalAlertDelivery) {
    const user = await tx.user.findUnique({ where: { id: row.recipientId }, select: { name: true } });
    return { id: row.id, channel: "email" as const, status: row.status, recipientId: row.recipientId, recipientName: user?.name ?? "Former workspace member", attempts: row.attempts, lastAttemptAt: row.lastAttemptAt, sentAt: row.sentAt, outcome: row.outcome, lastError: row.outcome };
  }
  async function reconcile(wid: string) {
    return database.$transaction(async (tx) => { await lockWorkspace(tx, wid); await context(tx, wid); return reconcileTx(tx, wid, now()); }, { timeout: 60_000 });
  }
  async function processNotifications(input: { limit?: number } = {}) {
    const limit = bounded(input.limit, 20, 100), result = { sent: 0, failed: 0, suppressed: 0, unknown: 0 };
    await assertNotRestoreTarget(database);
    if (!await database.$transaction(available)) return result;
    const candidates = await database.operationalAlertDelivery.findMany({ where: { OR: [{ status: "queued" }, { status: "sending", leaseExpiresAt: { lte: now() } }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: limit, select: { id: true, workspaceId: true } });
    for (const candidate of candidates) {
      const claim: { outcome: "unknown" | "suppressed" } | { leaseId: string } | null = await database.$transaction(async (tx) => {
        await lockWorkspace(tx, candidate.workspaceId); await context(tx, candidate.workspaceId); await assertNotRestoreTarget(tx);
        const delivery = await tx.operationalAlertDelivery.findUnique({ where: { id: candidate.id }, include: { alert: true } });
        if (!delivery || !["queued", "sending"].includes(delivery.status)) return null;
        if (delivery.status === "sending") {
          if (!delivery.leaseExpiresAt || delivery.leaseExpiresAt > now()) return null;
          await tx.operationalAlertDelivery.update({ where: { id: delivery.id }, data: { status: "unknown", outcome: DELIVERY_OUTCOMES.unknown, leaseId: null, leaseExpiresAt: null } }); return { outcome: "unknown" as const };
        }
        if (!await recipient(tx, candidate.workspaceId, delivery.alert, delivery.recipientId)) {
          await tx.operationalAlertDelivery.update({ where: { id: delivery.id }, data: { status: "suppressed", outcome: DELIVERY_OUTCOMES.suppressed } }); return { outcome: "suppressed" as const };
        }
        const leaseId = randomUUID();
        await tx.operationalAlertDelivery.update({ where: { id: delivery.id }, data: { status: "sending", attempts: 1, lastAttemptAt: now(), leaseId, leaseExpiresAt: new Date(now().getTime() + 120_000) } });
        return { leaseId };
      }, { timeout: 60_000 });
      if (!claim) continue;
      if ("outcome" in claim) { result[claim.outcome]++; continue; }
      // The intent is committed before delivery. The second transaction holds
      // the same workspace lock as revocation and preferences while checking
      // current source authority immediately before the network boundary.
      const outcome = await database.$transaction(async (tx) => {
        await lockWorkspace(tx, candidate.workspaceId); await context(tx, candidate.workspaceId); await assertNotRestoreTarget(tx);
        const delivery = await tx.operationalAlertDelivery.findUnique({ where: { id: candidate.id }, include: { alert: true } });
        if (!delivery || delivery.status !== "sending" || delivery.leaseId !== claim.leaseId) return null;
        const eligible = await recipient(tx, candidate.workspaceId, delivery.alert, delivery.recipientId);
        if (!eligible) { await tx.operationalAlertDelivery.update({ where: { id: delivery.id }, data: { status: "suppressed", outcome: DELIVERY_OUTCOMES.suppressed, leaseId: null, leaseExpiresAt: null } }); return "suppressed" as const; }
        const href = `/workspaces/${candidate.workspaceId}/alerts/${delivery.alertId}`;
        let sent: "sent" | "failed" | "unknown" = "failed";
        if (configuration.notificationAdapter) {
          try { sent = (await configuration.notificationAdapter.send({ idempotencyKey: `operational-alert:${delivery.id}`, recipient: { id: eligible.person.id, email: eligible.person.email }, workspaceId: candidate.workspaceId, alertId: delivery.alertId, type: delivery.alert.type as AlertType, subject: `DoodleFleet: ${ALERT_LABELS[delivery.alert.type as AlertType]}`, text: `An operational issue needs attention. Sign in to review the protected record and its next safe action. ${configuration.baseURL ? new URL(href, configuration.baseURL).href : href}`, href })).outcome; }
          catch { sent = "unknown"; }
        }
        if (!["sent", "failed", "unknown"].includes(sent)) sent = "unknown";
        await tx.operationalAlertDelivery.update({ where: { id: delivery.id }, data: { status: sent, sentAt: sent === "sent" ? now() : null, outcome: sent === "sent" ? null : DELIVERY_OUTCOMES[sent], leaseId: null, leaseExpiresAt: null } });
        // This send executes the recipient's explicit preference. Only safe
        // internal references and outcomes enter their workspace audit.
        await appendGovernanceAudit(tx, { workspaceId: candidate.workspaceId, actor: eligible.person, action: `operational_notification_${sent}`, subjectType: "operational_delivery", subjectId: delivery.id, version: delivery.alertId, outcome: sent === "sent" ? "confirmed" : sent === "unknown" ? "unknown" : "failed", at: now() });
        return sent;
      }, { timeout: 60_000 });
      if (outcome) result[outcome]++;
    }
    return result;
  }
  return {
    reconcile,
    list(actor: WorkspaceActor, wid: string, query: { status?: unknown; type?: unknown; page?: unknown } = {}): Promise<OperationalAlertList> {
      const page = bounded(query.page, 1, 1_000_000), status = query.status ?? "open", type = query.type ?? "all";
      if (!["open", "resolved", "all"].includes(String(status)) || type !== "all" && !isType(type)) fail("Choose a supported operational alert filter.");
      return scoped(actor, wid, async (tx, access, person, at) => {
        await reconcileTx(tx, wid, at);
        const rows = await tx.operationalAlert.findMany({ where: { workspaceId: wid, ...(status !== "all" ? { status: String(status) } : {}), ...(type !== "all" ? { type: String(type) } : {}) }, orderBy: [{ openedAt: "desc" }, { id: "desc" }] }), records: OperationalAlertRecord[] = [];
        for (const row of rows) { try { records.push(await view(tx, person, wid, row)); } catch (error) { if (!canIgnore(error)) throw error; } }
        return { access, records: records.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: records.length, page, pageSize: PAGE_SIZE };
      });
    },
    detail(actor: WorkspaceActor, wid: string, id: string): Promise<OperationalAlertDetail> {
      return scoped(actor, wid, async (tx, access, person, at) => {
        await reconcileTx(tx, wid, at); const row = await tx.operationalAlert.findFirst({ where: { id: uuid(id), workspaceId: wid } }); if (!row) fail("Operational alert not found.", 404);
        const alert = await view(tx, person, wid, row), deliveries = await tx.operationalAlertDelivery.findMany({ where: { workspaceId: wid, alertId: row.id, ...(access.role === "owner" ? {} : { recipientId: person.id }) }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
        const result = []; for (const delivery of deliveries) result.push(await deliveryView(tx, delivery)); return { access, alert, deliveries: result };
      });
    },
    destination(actor: WorkspaceActor, wid: string, id: string) { return scoped(actor, wid, async (tx, _access, person, at) => { await reconcileTx(tx, wid, at); const row = await tx.operationalAlert.findFirst({ where: { id: uuid(id), workspaceId: wid } }); if (!row) fail("Operational alert not found.", 404); const current = await assertAlertSourceAccess(tx, person, wid, source(row), now()); return { href: current.href }; }); },
    preferences(actor: WorkspaceActor, wid: string) { return scoped(actor, wid, (tx, access, person) => preferences(tx, access, person.id)); },
    savePreferences(actor: WorkspaceActor, wid: string, value: unknown) {
      if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !["emailTypes", "requestKey"].includes(key))) fail("Choose only your supported operational notification preferences.");
      const input = value as { emailTypes?: unknown; requestKey?: unknown };
      if (!Array.isArray(input.emailTypes) || input.emailTypes.length > 5 || input.emailTypes.some((type) => !isType(type)) || new Set(input.emailTypes).size !== input.emailTypes.length) fail("Choose each supported operational alert type once.");
      const emailTypes = [...input.emailTypes as AlertType[]].sort(), requestKey = input.requestKey === undefined ? randomUUID() : uuid(input.requestKey);
      return scoped(actor, wid, async (tx, access, person, at) => {
        const version = createHash("sha256").update(JSON.stringify(emailTypes)).digest("hex");
        const prior = await tx.governanceAudit.findUnique({ where: { workspaceId_requestKey: { workspaceId: wid, requestKey } } });
        if (prior) {
          if (prior.actorId !== person.id || prior.action !== "operational_preferences_saved" || prior.subjectId !== person.id || prior.version !== version) fail("This preference retry belongs to a different selection.", 409);
          return preferences(tx, access, person.id);
        }
        for (const type of OPERATIONAL_ALERT_TYPES) await tx.operationalAlertPreference.upsert({ where: { workspaceId_userId_type_channel: { workspaceId: wid, userId: person.id, type, channel: "email" } }, create: { workspaceId: wid, userId: person.id, type, channel: "email", enabled: emailTypes.includes(type), updatedAt: at }, update: { enabled: emailTypes.includes(type), updatedAt: at } });
        await appendGovernanceAudit(tx, { workspaceId: wid, actor: person, action: "operational_preferences_saved", subjectType: "operational_preferences", subjectId: person.id, version, outcome: "confirmed", at, requestKey });
        await reconcileTx(tx, wid, at); return preferences(tx, access, person.id);
      });
    },
    processNotifications,
    async runOnce(input: { workspaceLimit?: number; deliveryLimit?: number } = {}) {
      const result = { workspaces: 0, opened: 0, resolved: 0, queued: 0, sent: 0, failed: 0, suppressed: 0, unknown: 0 };
      await assertNotRestoreTarget(database); if (!await database.$transaction(available)) return result;
      const workspaces = await database.workspace.findMany({ orderBy: [{ operationalAlertsCheckedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }], take: bounded(input.workspaceLimit, 100, 1000), select: { id: true } });
      for (const workspace of workspaces) { const changed = await reconcile(workspace.id); result.workspaces++; result.opened += changed.opened; result.resolved += changed.resolved; result.queued += changed.queued; }
      const deliveries = await processNotifications({ limit: input.deliveryLimit }); return { ...result, sent: deliveries.sent, failed: deliveries.failed, suppressed: deliveries.suppressed, unknown: deliveries.unknown };
    },
  };
}
