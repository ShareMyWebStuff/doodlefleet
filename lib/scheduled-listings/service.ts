import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { publishConnection } from "@/lib/etsy-publishing/service";
import { currentMaterialApproval, syncEvent, syncJob, syncJson, syncLink, syncReview } from "@/lib/etsy-sync/data";
import { createEtsySyncService, syncContextMatches, syncEffects } from "@/lib/etsy-sync/service";
import { syncDecisions, syncFields, syncHash, syncUuid, syncValueHash, type EtsySyncConnectionCheck, type EtsySyncFieldRecord, type EtsySyncWithSession } from "@/lib/etsy-sync/policy";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { findSchedule, scheduleEvent, scheduleFingerprint, scheduledInclude, scheduleRecord, type StoredSchedule } from "./data";
import { resolveScheduledTime, ScheduleValidationError, type ScheduleLocalInput, type ScheduledChange } from "./policy";

const localFields = ["localDate", "localTime", "timeZone", "disambiguation"] as const;
function localInput(input: Record<string, unknown>): ScheduleLocalInput { return { localDate: input.localDate as string, localTime: input.localTime as string, timeZone: input.timeZone as string, ...(input.disambiguation !== undefined && input.disambiguation !== "" ? { disambiguation: input.disambiguation as "earlier" | "later" } : {}) }; }
function versionInput(value: unknown) { if (!Number.isSafeInteger(value) || Number(value) < 1) throw new ScheduleValidationError("version", "Refresh the current schedule before changing it.", 409); return value as number; }

export function createScheduledListingService(configuration: { database: PrismaClient; withSession: EtsySyncWithSession; checkConnection?: EtsySyncConnectionCheck; now?: () => Date }) {
  const { database } = configuration, sync = createEtsySyncService(configuration);
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new ScheduleValidationError("time", "Use a valid server time."); return at; }
  async function exactApproval(tx: Prisma.TransactionClient, access: WorkspaceAccess, row: StoredSchedule) {
    const link = await syncLink(tx, access.id, row.listingId), approval = await currentMaterialApproval(tx, access, link, now());
    const listing = await tx.listing.findFirst({ where: { id: row.listingId, workspaceId: access.id }, select: { titleVersion: true, updatedAt: true, editorState: { select: { version: true } } } });
    if (!approval || approval.id !== row.approvalId || approval.fingerprint !== row.approvalFingerprint || approval.revision !== row.approvalRevision || !listing || listing.titleVersion !== row.titleVersion || (listing.editorState?.version ?? 0) !== row.editorVersion || listing.updatedAt.getTime() !== row.listingUpdatedAt.getTime()) throw new ScheduleValidationError("revision", "The listing changed after this schedule preview. Review the current listing and create a new schedule; the newer edit will not be sent silently.", 409);
    return { link, approval };
  }
  async function event(tx: Prisma.TransactionClient, access: WorkspaceAccess, row: StoredSchedule, actor: WorkspaceActor, action: string, requestKey: string, details: Record<string, unknown>) {
    const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
    await scheduleEvent(tx, row, action, "confirmed", at, details, requestKey, person);
    await appendGovernanceAudit(tx, { workspaceId: access.id, actor: person, action, subjectType: "scheduled_listing", subjectId: row.id, version: String(row.version), outcome: "confirmed", at, requestKey });
  }
  function detail(access: WorkspaceAccess, row: StoredSchedule) { return { access, schedule: scheduleRecord(row) }; }
  async function previousMutation(tx: Prisma.TransactionClient, row: StoredSchedule, action: string, requestKey: string, fingerprint: string) {
    const previous = await tx.scheduledListingEvent.findUnique({ where: { workspaceId_requestKey: { workspaceId: row.workspaceId, requestKey } } });
    if (!previous) return false;
    if (previous.scheduleId !== row.id || previous.action !== action || (previous.details as { requestFingerprint?: string }).requestFingerprint !== fingerprint) throw new ScheduleValidationError("requestKey", "This request key belongs to another exact schedule action.", 409);
    return true;
  }
  return {
    forListing(actor: WorkspaceActor, workspaceId: string, listingId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const link = await syncLink(tx, workspaceId, listingId), approval = await currentMaterialApproval(tx, access, link, now()), review = await tx.etsySyncReview.findFirst({ where: { workspaceId, listingId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }] }), schedules = await tx.scheduledListingUpdate.findMany({ where: { workspaceId, listingId, status: { not: "preview" } }, include: scheduledInclude, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 50 });
        return { access, listing: { id: listingId, title: link.listing.title }, shop: { id: link.shopId, name: link.shop.name }, currentApproval: approval ? { id: approval.id, revision: approval.revision, fingerprint: approval.fingerprint } : null, fields: (review?.fields ?? []) as unknown as EtsySyncFieldRecord[], schedules: schedules.map(scheduleRecord) };
      });
    },
    list(actor: WorkspaceActor, workspaceId: string) { return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
      // Old completed history must never push a pending update out of the queue.
      const active = await tx.scheduledListingUpdate.findMany({ where: { workspaceId, status: { in: ["pending", "paused", "executing", "uncertain"] } }, include: scheduledInclude, orderBy: [{ scheduledAt: "asc" }, { id: "asc" }] });
      const history = await tx.scheduledListingUpdate.findMany({ where: { workspaceId, status: { in: ["completed", "cancelled"] } }, include: scheduledInclude, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 50 });
      return { access, schedules: [...active, ...history].map(scheduleRecord) };
    }); },
    get(actor: WorkspaceActor, workspaceId: string, id: string) { return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => detail(access, await findSchedule(tx, workspaceId, id))); },
    async preview(actor: WorkspaceActor, workspaceId: string, listingId: string, value: unknown) {
      const input = syncFields(value, ["requestKey", "fields", ...localFields]), requestKey = syncUuid(input.requestKey, "requestKey"), timing = resolveScheduledTime(localInput(input));
      if (!Array.isArray(input.fields) || !input.fields.length || input.fields.length > 10000 || input.fields.some((field) => typeof field !== "string" || field.length > 160) || new Set(input.fields).size !== input.fields.length) throw new ScheduleValidationError("fields", "Choose each approved field to update once.");
      const fields = (input.fields as string[]).sort(), requestFingerprint = syncHash({ listingId, timing, fields });
      const previous = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => { const row = await tx.scheduledListingUpdate.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, include: scheduledInclude }); if (!row) return null; if (row.requestFingerprint !== requestFingerprint || row.listingId !== listingId || row.requesterId !== actor.id) throw new ScheduleValidationError("requestKey", "This preview key belongs to different schedule values.", 409); return detail(access, row); });
      if (previous) return previous;
      if (timing.scheduledAt <= now()) throw new ScheduleValidationError("localTime", "Choose an execution time in the future.");
      const checked = await sync.check(actor, workspaceId, listingId, { requestKey: randomUUID() }), review = checked.review!;
      if (review.remoteState !== "active") throw new ScheduleValidationError("listingId", "Schedule updates only for a confirmed live Etsy listing. Publish the approved initial listing first.", 409);
      if (review.fields.some((field) => field.classification === "conflict")) throw new ScheduleValidationError("conflict", "Resolve the current Etsy sync conflict before scheduling this listing.", 409);
      const decisions = fields.map((fieldKey) => ({ fieldKey, choice: "keep_local" as const }));
      for (const fieldKey of fields) { const field = review.fields.find((row) => row.fieldKey === fieldKey); if (!field || !field.available || field.field === "stock") throw new ScheduleValidationError("fields", "Choose available approved copy or price fields; stock uses its own current sync workflow."); if (field.classification === "no_baseline") throw new ScheduleValidationError("conflict", "This field has no confirmed sync baseline. Resolve it explicitly in Sync conflicts before scheduling.", 409); }
      const preview = await sync.preview(actor, workspaceId, listingId, { reviewId: review.id, fingerprint: review.fingerprint, decisions });
      const invalid = preview.effects.find((effect) => effect.error); if (invalid) throw new ScheduleValidationError("approval", invalid.error!, 409);
      if (!preview.effects.some((effect) => effect.etsyChanges)) throw new ScheduleValidationError("fields", "The selected values already match Etsy. Choose a changed approved field.");
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const prior = await tx.scheduledListingUpdate.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, include: scheduledInclude }); if (prior) { if (prior.requestFingerprint !== requestFingerprint || prior.requesterId !== actor.id) throw new ScheduleValidationError("requestKey", "This preview key belongs to another exact schedule.", 409); return detail(access, prior); }
        const link = await syncLink(tx, workspaceId, listingId), approval = await currentMaterialApproval(tx, access, link, now()), listing = await tx.listing.findUniqueOrThrow({ where: { id: listingId }, select: { titleVersion: true, updatedAt: true, editorState: { select: { version: true } } } });
        if (!approval || approval.snapshot.destination.shopId !== link.shopId || preview.effects.some((effect) => effect.requiresApproval && effect.approvalId !== approval.id)) throw new ScheduleValidationError("approval", "Obtain owner sign-off for this exact listing and destination before scheduling.", 409);
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now(), changes: ScheduledChange[] = fields.map((fieldKey) => { const field = review.fields.find((row) => row.fieldKey === fieldKey)!; return { fieldKey, field: field.field, before: field.remote, after: field.local }; });
        const data = { id: randomUUID(), workspaceId, listingId, shopId: link.shopId, listingTitle: link.listing.title, shopName: link.shop.name, requesterId: person.id, requesterName: person.name, ...timing, approvalId: approval.id, approvalRevision: approval.revision, approvalFingerprint: approval.fingerprint, titleVersion: listing.titleVersion, editorVersion: listing.editorState?.version ?? 0, listingUpdatedAt: listing.updatedAt, reviewId: review.id, reviewFingerprint: review.fingerprint, decisions: syncJson(decisions), changes: syncJson(changes), requestKey, requestFingerprint, createdAt: at, updatedAt: at };
        await tx.scheduledListingUpdate.create({ data: { ...data, fingerprint: scheduleFingerprint(data) } });
        const row = await findSchedule(tx, workspaceId, data.id); await scheduleEvent(tx, row, "schedule_previewed", "requested", at, { approvalId: approval.id, fieldKeys: fields });
        return detail(access, await findSchedule(tx, workspaceId, data.id));
      });
    },
    async confirm(actor: WorkspaceActor, workspaceId: string, listingId: string, value: unknown) {
      const input = syncFields(value, ["previewId", "fingerprint", "requestKey", "confirmed"]), previewId = syncUuid(input.previewId, "previewId"), requestKey = syncUuid(input.requestKey, "requestKey");
      if (input.confirmed !== true) throw new ScheduleValidationError("confirmed", "Explicitly confirm this exact schedule and destination.");
      const prepared = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => { const row = await findSchedule(tx, workspaceId, previewId); if (row.listingId !== listingId || row.fingerprint !== input.fingerprint || row.requesterId !== actor.id) throw new ScheduleValidationError("fingerprint", "Confirm only the exact schedule preview opened for this listing.", 409); return { access, row }; });
      if (prepared.row.status !== "preview") return detail(prepared.access, prepared.row);
      const checked = await sync.preview(actor, workspaceId, listingId, { reviewId: prepared.row.reviewId, fingerprint: prepared.row.reviewFingerprint, decisions: prepared.row.decisions });
      if (!checked.canApply) throw new ScheduleValidationError("approval", checked.effects.find((effect) => effect.error)?.error ?? "This exact update needs a fresh review.", 409);
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const row = await findSchedule(tx, workspaceId, previewId); if (row.status !== "preview") return detail(access, row);
        if (row.scheduledAt <= now()) throw new ScheduleValidationError("localTime", "The preview time has passed. Create a preview with a future time.", 409);
        const { link, approval } = await exactApproval(tx, access, row), review = await syncReview(tx, workspaceId, listingId, row.reviewId), decisions = syncDecisions(row.decisions), effects = await syncEffects(tx, access, link, review, decisions, now()), connection = (await publishConnection(tx, workspaceId, row.shopId)).context;
        syncContextMatches(review, connection);
        if (effects.effects.some((effect) => effect.error)) throw new ScheduleValidationError("approval", effects.effects.find((effect) => effect.error)!.error!, 409);
        const existing = await tx.etsySyncJob.findFirst({ where: { reviewId: row.reviewId } }); if (existing) throw new ScheduleValidationError("reviewId", "This exact comparison already has a sync decision. Open a new schedule preview.", 409);
        const at = now(), job = await tx.etsySyncJob.create({ data: { workspaceId, linkId: link.id, listingId, shopId: row.shopId, reviewId: row.reviewId, fingerprint: row.reviewFingerprint, decisionHash: syncHash([...decisions].sort((a, b) => a.fieldKey.localeCompare(b.fieldKey))), approvalId: approval.id, approvalFingerprint: approval.fingerprint, connectionId: review.connectionId, connectionGeneration: review.connectionGeneration, externalShopId: review.externalShopId, externalShopName: review.externalShopName, externalListingId: review.externalListingId, requestKey: row.id, requesterId: row.requesterId, requesterName: row.requesterName, nextAttemptAt: row.scheduledAt, createdAt: at, updatedAt: at } });
        const reviewedFields = review.fields as unknown as EtsySyncFieldRecord[];
        await tx.etsySyncJobItem.createMany({ data: decisions.map((decision, position) => { const field = reviewedFields.find((entry) => entry.fieldKey === decision.fieldKey)!, effect = effects.effects.find((entry) => entry.fieldKey === decision.fieldKey)!; if (syncValueHash(field.local) !== syncValueHash(effect.value)) throw new ScheduleValidationError("fields", "The approved value changed. Review a new schedule.", 409); return { workspaceId, jobId: job.id, fieldKey: field.fieldKey, field: field.field, sku: field.sku, snapshot: syncJson(field), decision: syncJson({ ...decision, position }), value: syncJson(effect.value), target: effect.target }; }) });
        await tx.scheduledListingUpdate.update({ where: { id: row.id }, data: { status: "pending", confirmedAt: at, confirmationKey: requestKey, syncJobId: job.id, updatedAt: at } });
        await syncEvent(tx, job, "scheduled_update_confirmed", { scheduleId: row.id, scheduledAt: row.scheduledAt.toISOString(), approvalId: row.approvalId }, at);
        await event(tx, access, row, actor, "listing_update_scheduled", requestKey, { scheduledAt: row.scheduledAt.toISOString(), timeZone: row.timeZone, requestFingerprint: syncHash(input) });
        return detail(access, await findSchedule(tx, workspaceId, row.id));
      });
    },
    reschedule(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown) {
      const input = syncFields(value, ["version", "requestKey", ...localFields]), version = versionInput(input.version), requestKey = syncUuid(input.requestKey, "requestKey"), timing = resolveScheduledTime(localInput(input)), requestFingerprint = syncHash(input);
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const row = await findSchedule(tx, workspaceId, id); if (await previousMutation(tx, row, "listing_update_rescheduled", requestKey, requestFingerprint)) return detail(access, row);
        if (timing.scheduledAt <= now()) throw new ScheduleValidationError("localTime", "Choose an execution time in the future.");
        if (row.version !== version) throw new ScheduleValidationError("version", "This schedule changed in another tab. Refresh before rescheduling.", 409);
        if (!scheduleRecord(row).canReschedule || !row.syncJobId) throw new ScheduleValidationError("status", row.outboundStartedAt ? "The outbound operation has already started. Check its actual result instead of rescheduling." : "Only a pending or paused unsent update can be rescheduled.", 409);
        await exactApproval(tx, access, row); const connection = (await publishConnection(tx, workspaceId, row.shopId)).context;
        const job = await syncJob(tx, workspaceId, row.syncJobId); if (job.items.some((item) => item.writeAttemptedAt || ["confirmed", "local_saved"].includes(item.status))) throw new ScheduleValidationError("status", "An outbound item already started. Check Etsy outcome before any further action.", 409);
        if (job.externalShopId !== connection.externalShopId) throw new ScheduleValidationError("connection", "Reconnect the original Etsy shop before rescheduling this update.", 409);
        const updated = { ...row, ...timing }, at = now();
        await tx.scheduledListingUpdate.update({ where: { id }, data: { ...timing, status: "pending", version: { increment: 1 }, fingerprint: scheduleFingerprint(updated), lastError: null, errorKind: null, updatedAt: at } });
        await tx.etsySyncJob.update({ where: { id: job.id }, data: { status: "queued", nextAttemptAt: timing.scheduledAt, leaseId: null, leaseExpiresAt: null, retryAttempt: 0, connectionId: connection.connectionId, connectionGeneration: connection.generation, updatedAt: at } });
        await tx.etsySyncJobItem.updateMany({ where: { jobId: job.id }, data: { status: "queued", lastError: null, errorKind: null } });
        await event(tx, access, row, actor, "listing_update_rescheduled", requestKey, { previousScheduledAt: row.scheduledAt.toISOString(), scheduledAt: timing.scheduledAt.toISOString(), timeZone: timing.timeZone, requestFingerprint });
        return detail(access, await findSchedule(tx, workspaceId, id));
      });
    },
    cancel(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown) {
      const input = syncFields(value, ["version", "requestKey", "confirmed"]), version = versionInput(input.version), requestKey = syncUuid(input.requestKey, "requestKey"), requestFingerprint = syncHash(input);
      if (input.confirmed !== true) throw new ScheduleValidationError("confirmed", "Explicitly confirm cancellation of this update.");
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const row = await findSchedule(tx, workspaceId, id); if (await previousMutation(tx, row, "listing_update_cancelled", requestKey, requestFingerprint)) return detail(access, row);
        if (row.version !== version) throw new ScheduleValidationError("version", "This schedule changed in another tab. Refresh before cancelling.", 409);
        if (!scheduleRecord(row).canCancel || !row.syncJobId) throw new ScheduleValidationError("status", row.outboundStartedAt ? "The outbound operation has already started. Cancellation cannot be confirmed; check its actual Etsy outcome." : "Only a pending or paused unsent update can be cancelled.", 409);
        const job = await syncJob(tx, workspaceId, row.syncJobId); if (job.items.some((item) => item.writeAttemptedAt)) throw new ScheduleValidationError("status", "The outbound operation has already started. Check its actual Etsy outcome.", 409);
        const at = now(); await tx.scheduledListingUpdate.update({ where: { id }, data: { status: "cancelled", version: { increment: 1 }, cancelledAt: at, updatedAt: at, lastError: null, errorKind: null } });
        await tx.etsySyncJob.update({ where: { id: job.id }, data: { status: "cancelled", leaseId: null, leaseExpiresAt: null, updatedAt: at } });
        await event(tx, access, row, actor, "listing_update_cancelled", requestKey, { requestFingerprint });
        return detail(access, await findSchedule(tx, workspaceId, id));
      });
    },
  };
}
