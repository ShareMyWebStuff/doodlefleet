import "server-only";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { getGovernanceOwner } from "./access";
import { appendGovernanceAudit } from "./audit";
import { GOVERNANCE_DATA_CLASSES, RETENTION_CLASSES, type GovernanceDataClass, type RetentionDTO, type RetentionDeletionDTO, type RetentionPreviewDTO } from "./retention-policy";
import { collectMarketingRetention, isMarketingRetentionClass, marketingRetentionProtection, marketingRetentionSubjectExists, redactMarketingRetention } from "./retention-marketing";

type Tx = Prisma.TransactionClient;
type Scope = Awaited<ReturnType<typeof getGovernanceOwner>>;
type Candidate = { subjectId: string; eligible: boolean; reason: string; fileCount: number; recordCount?: number };
const day = 86_400_000;
function fail(message: string, status = 400): never { throw new WorkspaceAccessError(status, message); }
function fields(value: unknown, allowed: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) fail("Provide only the supported retention fields.");
  return value as Record<string, unknown>;
}
function text(value: unknown, label: string, maximum = 2000) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) fail(`Provide a valid ${label}.`);
  return value.trim().normalize("NFC");
}
function uuid(value: unknown, label: string) { const id = text(value, label, 100); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(id)) fail(`Provide a valid ${label}.`); return id; }
function dataClass(value: unknown): GovernanceDataClass { if (!(GOVERNANCE_DATA_CLASSES as readonly unknown[]).includes(value)) fail("Choose a supported retention data class."); return value as GovernanceDataClass; }
function digest(value: unknown) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function json(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }
function candidates(value: Prisma.JsonValue) { return value as unknown as Candidate[]; }
function previewDTO(row: { id: string; dataClass: string; createdAt: Date; policyDays: number; cutoffAt: Date; candidates: Prisma.JsonValue }): RetentionPreviewDTO {
  const rows = candidates(row.candidates), eligible = rows.filter((item) => item.eligible), protectedRows = rows.filter((item) => !item.eligible);
  return { id: row.id, dataClass: row.dataClass as GovernanceDataClass, createdAt: row.createdAt, policyDays: row.policyDays, cutoffDate: row.cutoffAt.toISOString(), candidates: rows.map(({ subjectId, eligible, reason }) => ({ subjectId, eligible, reason })), eligibleCount: eligible.length, protectedCount: protectedRows.length, eligibleRecordCount: eligible.reduce((n, item) => n + (item.recordCount ?? 1), 0), eligibleFileCount: eligible.reduce((n, item) => n + item.fileCount, 0), protectedRecordCount: protectedRows.reduce((n, item) => n + (item.recordCount ?? 1), 0), protectedFileCount: protectedRows.reduce((n, item) => n + item.fileCount, 0) };
}

export function createGovernanceRetention(configuration: { database: PrismaClient; storage: ArtworkStorage; now?: () => Date }) {
  const { database, storage } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) fail("Use a valid retention clock."); return at; }
  async function scoped<T>(actor: WorkspaceActor, wid: string, work: (tx: Tx, scope: Scope, at: Date) => Promise<T>) {
    return database.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true)`;
      await lockWorkspace(tx, wid); const scope = await getGovernanceOwner(tx, actor, wid), at = now();
      await tx.$executeRaw`SELECT set_config('peppypress.retention_actor',${scope.actor.id},true),set_config('peppypress.retention_workspace',${wid},true),set_config('peppypress.retention_now',${at.toISOString()},true)`;
      return work(tx, scope, at);
    }, { timeout: 120_000 });
  }
  async function retry(tx: Tx, wid: string, key: string, action: string, input: unknown) {
    const previous = await tx.governanceRetentionMutation.findUnique({ where: { workspaceId_requestKey: { workspaceId: wid, requestKey: key } } });
    if (previous && (previous.action !== action || previous.fingerprint !== digest(input))) fail("This request key belongs to another retention decision.", 409);
    return previous;
  }
  async function remember(tx: Tx, wid: string, key: string, action: string, input: unknown, at: Date, resultId?: string) {
    await tx.governanceRetentionMutation.create({ data: { workspaceId: wid, requestKey: key, action, fingerprint: digest(input), resultId, createdAt: at } });
  }
  async function audit(tx: Tx, scope: Scope, at: Date, action: string, subjectId: string, outcome: "requested" | "confirmed" | "failed" | "held", version?: string) {
    await appendGovernanceAudit(tx, { workspaceId: scope.access.id, actor: scope.actor, action, subjectType: "retention", subjectId, version, outcome, at });
  }
  async function policyDays(tx: Tx, wid: string, kind: GovernanceDataClass) { return (await tx.governanceRetentionPolicy.findUnique({ where: { workspaceId_dataClass: { workspaceId: wid, dataClass: kind } } }))?.days ?? RETENTION_CLASSES[kind].days; }
  async function deletionDTO(tx: Tx, wid: string, id: string): Promise<RetentionDeletionDTO> {
    const row = await tx.governanceRetentionDeletion.findFirst({ where: { id, workspaceId: wid } });
    if (!row) fail("Retention deletion record not found.", 404);
    const items = await tx.governanceRetentionItem.findMany({ where: { deletionId: id, workspaceId: wid }, orderBy: { subjectId: "asc" } });
    return { id: row.id, previewId: row.previewId, status: row.status as RetentionDeletionDTO["status"], createdAt: row.createdAt, completedAt: row.completedAt, items: items.map((item) => ({ subjectId: item.subjectId, status: item.status === "pending" ? "failed" : item.status as "deleted" | "held" | "failed", reason: item.status === "pending" ? "This item is awaiting a retained deletion attempt." : item.reason })) };
  }
  async function read(tx: Tx, scope: Scope): Promise<RetentionDTO> {
    const wid = scope.access.id, saved = await tx.governanceRetentionPolicy.findMany({ where: { workspaceId: wid } });
    const holds = await tx.governanceRetentionHold.findMany({ where: { workspaceId: wid, releasedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    const previews = await tx.governanceRetentionPreview.findMany({ where: { workspaceId: wid }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20 });
    const deletions = await tx.governanceRetentionDeletion.findMany({ where: { workspaceId: wid }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20 });
    return { access: scope.access, policies: GOVERNANCE_DATA_CLASSES.map((kind) => ({ dataClass: kind, days: saved.find((row) => row.dataClass === kind)?.days ?? RETENTION_CLASSES[kind].days, canDelete: RETENTION_CLASSES[kind].canDelete, reason: RETENTION_CLASSES[kind].reason })), holds: holds.map((row) => ({ id: row.id, dataClass: row.dataClass as GovernanceDataClass, subjectId: row.subjectId, reason: row.reason, actorName: row.actorName, createdAt: row.createdAt })), previews: previews.map(previewDTO), deletions: await Promise.all(deletions.map((row) => deletionDTO(tx, wid, row.id))) };
  }
  async function subjectExists(tx: Tx, wid: string, kind: GovernanceDataClass, id: string) {
    if (isMarketingRetentionClass(kind)) { if (!await marketingRetentionSubjectExists(tx, wid, kind, id)) fail("Choose a retention subject in this exact workspace.", 404); return; }
    const where = { id, workspaceId: wid };
    const row = kind === "abandoned_artwork_uploads" ? await tx.artworkUpload.findFirst({ where, select: { id: true } }) : kind === "artwork_versions" ? await tx.artworkVersion.findFirst({ where, select: { id: true } }) : kind === "customer_cases" ? await tx.customerCase.findFirst({ where, select: { id: true } }) : await tx.transactionEntry.findFirst({ where, select: { id: true } });
    if (!row) fail("Choose a retention subject in this exact workspace.", 404);
  }
  async function uploadProtection(tx: Tx, wid: string, subjectId: string, cutoff: Date, at: Date): Promise<{ reason: string | null; key: string | null; removed?: boolean }> {
    const row = await tx.artworkUpload.findFirst({ where: { id: subjectId, workspaceId: wid } });
    if (!row) return { reason: "The original staging upload is unavailable. No bytes were removed.", key: null };
    if (row.status === "completed" || await tx.artworkVersion.findFirst({ where: { workspaceId: wid, uploadId: row.id }, select: { id: true } })) return { reason: "A completed immutable master or referenced version protects this upload.", key: null };
    if (row.failureReason === "retention_deleted" || await tx.governanceRetentionItem.findFirst({ where: { workspaceId: wid, subjectId, status: "deleted" }, select: { id: true } })) return { reason: "The staging bytes already have a completed deletion record; retained metadata is not deleted again.", key: null, removed: true };
    if (row.createdAt > cutoff || row.createdAt.getTime() + day > at.getTime() || row.expiresAt.getTime() + day > at.getTime()) return { reason: "The policy cutoff or 24-hour post-expiry recovery period has not passed.", key: null };
    if (row.operationExpiresAt && row.operationExpiresAt > at) return { reason: "An active validation or completion lease protects this upload.", key: null };
    const explicitHold = await tx.governanceRetentionHold.findFirst({ where: { workspaceId: wid, dataClass: "abandoned_artwork_uploads", subjectId, releasedAt: null }, select: { reason: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    if (explicitHold) return { reason: explicitHold.reason, key: null };
    if (!row.stagingKey.startsWith(`artwork-staging/${wid}/${row.artworkId}/${row.id}/`)) return { reason: "The retained object key is outside this exact workspace's staging location.", key: null };
    return { reason: null, key: row.stagingKey };
  }
  async function collect(tx: Tx, wid: string, kind: GovernanceDataClass, cutoff: Date, at: Date): Promise<Candidate[]> {
    if (isMarketingRetentionClass(kind)) return collectMarketingRetention(tx, wid, kind, cutoff, at);
    if (kind === "abandoned_artwork_uploads") {
      const rows = await tx.artworkUpload.findMany({ where: { workspaceId: wid, createdAt: { lte: cutoff }, status: { not: "completed" } }, orderBy: { id: "asc" } });
      const result: Candidate[] = [];
      for (const row of rows) { const check = await uploadProtection(tx, wid, row.id, cutoff, at); result.push({ subjectId: row.id, eligible: !check.reason, reason: check.reason ?? "Expired unreferenced staging file; eligible only after fresh permission, hold and lease checks at confirmation.", fileCount: check.removed ? 0 : 1 }); }
      return result;
    }
    const rows = kind === "artwork_versions" ? await tx.artworkVersion.findMany({ where: { workspaceId: wid, createdAt: { lte: cutoff } }, select: { id: true } }) : kind === "customer_cases" ? await tx.customerCase.findMany({ where: { workspaceId: wid, createdAt: { lte: cutoff } }, select: { id: true } }) : await tx.transactionEntry.findMany({ where: { workspaceId: wid, occurredAt: { lte: cutoff } }, select: { id: true } });
    const result: Candidate[] = [];
    for (const row of rows) result.push({ subjectId: row.id, eligible: false, reason: RETENTION_CLASSES[kind].reason, fileCount: kind === "artwork_versions" ? 1 : kind === "customer_cases" ? await tx.customerCaseEvidence.count({ where: { workspaceId: wid, caseId: row.id, status: "completed" } }) : 0 });
    return result.sort((left, right) => left.subjectId.localeCompare(right.subjectId));
  }
  return {
    retention(actor: WorkspaceActor, wid: string) { return scoped(actor, wid, (tx, scope) => read(tx, scope)); },
    savePolicy(actor: WorkspaceActor, wid: string, value: unknown) {
      const input = fields(value, ["dataClass", "days", "requestKey"]), kind = dataClass(input.dataClass), key = uuid(input.requestKey, "request key"), days = input.days;
      if (typeof days !== "number" || !Number.isSafeInteger(days) || days < 1 || days > 36500) fail("Choose a retention period from 1 to 36500 whole days.");
      const normalized = { dataClass: kind, days };
      return scoped(actor, wid, async (tx, scope, at) => {
        if (await retry(tx, wid, key, "policy_saved", normalized)) return read(tx, scope);
        const previous = await tx.governanceRetentionPolicy.findUnique({ where: { workspaceId_dataClass: { workspaceId: wid, dataClass: kind } } });
        const saved = await tx.governanceRetentionPolicy.upsert({ where: { workspaceId_dataClass: { workspaceId: wid, dataClass: kind } }, create: { workspaceId: wid, dataClass: kind, days, actorId: scope.actor.id, actorName: scope.actor.name, createdAt: at, updatedAt: at }, update: { days, revision: { increment: 1 }, actorId: scope.actor.id, actorName: scope.actor.name, updatedAt: at } });
        await remember(tx, wid, key, "policy_saved", normalized, at, saved.id);
        await audit(tx, scope, at, "retention_policy_saved", saved.id, "confirmed", String((previous?.revision ?? 0) + 1));
        return read(tx, scope);
      });
    },
    preview(actor: WorkspaceActor, wid: string, value: unknown) {
      const input = fields(value, ["dataClass", "requestKey"]), kind = dataClass(input.dataClass), key = uuid(input.requestKey, "request key");
      return scoped(actor, wid, async (tx, scope, at) => {
        const previous = await retry(tx, wid, key, "preview", { dataClass: kind });
        if (previous?.resultId) return previewDTO(await tx.governanceRetentionPreview.findFirstOrThrow({ where: { id: previous.resultId, workspaceId: wid } }));
        const days = await policyDays(tx, wid, kind), cutoff = new Date(at.getTime() - days * day), selected = await collect(tx, wid, kind, cutoff, at);
        const row = await tx.governanceRetentionPreview.create({ data: { workspaceId: wid, dataClass: kind, policyDays: days, cutoffAt: cutoff, candidates: json(selected), actorId: scope.actor.id, actorName: scope.actor.name, createdAt: at } });
        await remember(tx, wid, key, "preview", { dataClass: kind }, at, row.id);
        await audit(tx, scope, at, "retention_previewed", row.id, "requested");
        return previewDTO(row);
      });
    },
    hold(actor: WorkspaceActor, wid: string, value: unknown) {
      const input = fields(value, ["dataClass", "subjectId", "reason", "requestKey"]), kind = dataClass(input.dataClass), id = uuid(input.subjectId, "retention subject"), reason = text(input.reason, "hold reason"), key = uuid(input.requestKey, "request key"), normalized = { dataClass: kind, subjectId: id, reason };
      return scoped(actor, wid, async (tx, scope, at) => {
        if (await retry(tx, wid, key, "hold", normalized)) return read(tx, scope);
        await subjectExists(tx, wid, kind, id);
        if (kind === "abandoned_artwork_uploads" && await tx.governanceRetentionItem.findFirst({ where: { workspaceId: wid, subjectId: id, status: "deleted" }, select: { id: true } })) fail("The staging file was already removed. Its deletion evidence is retained; a new hold cannot restore its bytes.", 409);
        const hold = await tx.governanceRetentionHold.create({ data: { workspaceId: wid, dataClass: kind, subjectId: id, reason, actorId: scope.actor.id, actorName: scope.actor.name, createdAt: at } });
        await remember(tx, wid, key, "hold", normalized, at, hold.id);
        await audit(tx, scope, at, "retention_hold_recorded", id, "held");
        return read(tx, scope);
      });
    },
    releaseHold(actor: WorkspaceActor, wid: string, value: unknown) {
      const input = fields(value, ["holdId", "reason", "requestKey"]), id = uuid(input.holdId, "hold"), reason = text(input.reason, "release reason"), key = uuid(input.requestKey, "request key"), normalized = { holdId: id, reason };
      return scoped(actor, wid, async (tx, scope, at) => {
        if (await retry(tx, wid, key, "hold_released", normalized)) return read(tx, scope);
        const hold = await tx.governanceRetentionHold.findFirst({ where: { id, workspaceId: wid } }); if (!hold) fail("Retention hold not found.", 404);
        if (!hold.releasedAt) await tx.governanceRetentionHold.update({ where: { id }, data: { releasedAt: at, releasedById: scope.actor.id, releaseReason: reason } });
        await remember(tx, wid, key, "hold_released", normalized, at, id);
        await audit(tx, scope, at, "retention_hold_released", hold.subjectId, "confirmed");
        return read(tx, scope);
      });
    },
    async delete(actor: WorkspaceActor, wid: string, value: unknown) {
      const input = fields(value, ["previewId", "confirmed", "requestKey"]), id = uuid(input.previewId, "retention preview"), key = uuid(input.requestKey, "request key");
      if (input.confirmed !== true) fail("Explicitly confirm the retained deletion preview.");
      const operation = await scoped(actor, wid, async (tx, scope, at) => {
        const prior = await retry(tx, wid, key, "delete", { previewId: id });
        if (prior?.resultId) return tx.governanceRetentionDeletion.findFirstOrThrow({ where: { id: prior.resultId, workspaceId: wid } });
        const preview = await tx.governanceRetentionPreview.findFirst({ where: { id, workspaceId: wid } }); if (!preview) fail("Retention preview not found.", 404);
        const kind = dataClass(preview.dataClass);
        if (!RETENTION_CLASSES[kind].canDelete) fail("These records are retained under documented reference holds and cannot be deleted by this policy.", 409);
        if (await policyDays(tx, wid, kind) !== preview.policyDays) fail("The retention policy changed. Prepare and review a fresh preview.", 409);
        let row = await tx.governanceRetentionDeletion.findUnique({ where: { previewId: id } });
        if (!row) {
          row = await tx.governanceRetentionDeletion.create({ data: { workspaceId: wid, previewId: id, actorId: scope.actor.id, actorName: scope.actor.name, createdAt: at } });
          for (const candidate of candidates(preview.candidates)) await tx.governanceRetentionItem.create({ data: { workspaceId: wid, deletionId: row.id, subjectId: candidate.subjectId, status: candidate.eligible ? "pending" : "held", reason: candidate.reason } });
          await audit(tx, scope, at, "retention_deletion_requested", row.id, "requested");
        }
        await remember(tx, wid, key, "delete", { previewId: id }, at, row.id);
        return row;
      });
      const pending = await scoped(actor, wid, (tx) => tx.governanceRetentionItem.findMany({ where: { workspaceId: wid, deletionId: operation.id, status: { in: ["pending", "failed"] } }, select: { id: true }, orderBy: { subjectId: "asc" } }));
      for (const candidate of pending) await scoped(actor, wid, async (tx, scope, at) => {
        const item = await tx.governanceRetentionItem.findFirstOrThrow({ where: { id: candidate.id, workspaceId: wid, deletionId: operation.id } });
        if (!["pending", "failed"].includes(item.status)) return;
        const preview = await tx.governanceRetentionPreview.findFirstOrThrow({ where: { id: operation.previewId, workspaceId: wid } });
        const kind = dataClass(preview.dataClass), days = await policyDays(tx, wid, kind);
        if (isMarketingRetentionClass(kind)) {
          const protection = days !== preview.policyDays ? { reason: "The policy changed after preview. Prepare a fresh preview before disposal.", removed: false } : await marketingRetentionProtection(tx, wid, kind, item.subjectId, preview.cutoffAt, at);
          if (protection.reason || protection.removed) {
            await tx.governanceRetentionItem.update({ where: { id: item.id }, data: { status: "held", reason: protection.reason ?? "A completed privacy redaction already exists; this operation does not repeat it.", completedAt: at } });
            await audit(tx, scope, at, "retention_item_held", item.subjectId, "held"); return;
          }
          await tx.$executeRaw`SAVEPOINT pp_marketing_retention_redaction`;
          try {
            await redactMarketingRetention(tx, wid, kind, item.subjectId, at);
            await tx.governanceRetentionItem.update({ where: { id: item.id }, data: { status: "deleted", attempts: { increment: 1 }, reason: "Marketing private data redacted. Minimal address HMACs, durable suppression and safe historical facts remain.", completedAt: at } });
            await tx.$executeRaw`RELEASE SAVEPOINT pp_marketing_retention_redaction`;
          } catch {
            await tx.$executeRaw`ROLLBACK TO SAVEPOINT pp_marketing_retention_redaction`;
            await tx.$executeRaw`RELEASE SAVEPOINT pp_marketing_retention_redaction`;
            await tx.governanceRetentionItem.update({ where: { id: item.id }, data: { status: "failed", attempts: { increment: 1 }, reason: "Privacy redaction could not be confirmed. Retry this deletion; completed items and durable suppression will not be repeated or removed." } });
            await audit(tx, scope, at, "retention_item_failed", item.subjectId, "failed"); return;
          }
          await audit(tx, scope, at, "retention_item_deleted", item.subjectId, "confirmed"); return;
        }
        const protection = days !== preview.policyDays ? { reason: "The policy changed after preview. Prepare a fresh preview before disposal.", key: null } : await uploadProtection(tx, wid, item.subjectId, preview.cutoffAt, at);
        if (protection.reason || !protection.key) {
          await tx.governanceRetentionItem.update({ where: { id: item.id }, data: { status: "held", reason: protection.reason!, completedAt: at } });
          await audit(tx, scope, at, "retention_item_held", item.subjectId, "held"); return;
        }
        // The workspace lock serialises new holds and upload completion with
        // this last check and removal. S3 staging deletion is idempotent if a
        // crash occurs after remove and before the database checkpoint commits.
        try { await storage.remove(protection.key); }
        catch {
          await tx.governanceRetentionItem.update({ where: { id: item.id }, data: { status: "failed", attempts: { increment: 1 }, reason: "Private staging storage could not confirm removal. Retry this deletion; completed items will not repeat." } });
          await audit(tx, scope, at, "retention_item_failed", item.subjectId, "failed"); return;
        }
        await tx.artworkUpload.update({ where: { id: item.subjectId }, data: { status: "failed", failureReason: "retention_deleted", operationId: null, operationExpiresAt: null } });
        await tx.governanceRetentionItem.update({ where: { id: item.id }, data: { status: "deleted", attempts: { increment: 1 }, reason: "Expired staging bytes removed; original upload metadata and this deletion evidence are retained.", completedAt: at } });
        await audit(tx, scope, at, "retention_item_deleted", item.subjectId, "confirmed");
      });
      return scoped(actor, wid, async (tx, scope, at) => {
        const row = await tx.governanceRetentionDeletion.findFirstOrThrow({ where: { id: operation.id, workspaceId: wid } });
        const remaining = await tx.governanceRetentionItem.count({ where: { deletionId: row.id, workspaceId: wid, status: { in: ["pending", "failed"] } } });
        if (row.status !== "completed") {
          await tx.governanceRetentionDeletion.update({ where: { id: row.id }, data: { status: remaining ? "failed" : "completed", completedAt: remaining ? null : at } });
          await audit(tx, scope, at, remaining ? "retention_deletion_incomplete" : "retention_deletion_completed", row.id, remaining ? "failed" : "confirmed");
        }
        return deletionDTO(tx, wid, row.id);
      });
    },
  };
}
