import "server-only";

import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { publishConnection } from "@/lib/etsy-publishing/service";
import { EtsyLifecycleProviderError, lifecycleEligibility, lifecycleHash, type EtsyLifecycleSnapshot } from "@/lib/etsy/lifecycle-provider";
import { EtsyLifecycleValidationError, lifecycleAction, lifecycleExternalId, lifecycleFields, lifecyclePurpose, lifecycleUuid, type LifecycleConnection, type LifecycleConnectionCheck, type LifecycleJobRecord, type LifecycleWithSession } from "@/lib/etsy-lifecycle/policy";

const include = { events: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] } };
type Job = Prisma.EtsyLifecycleJobGetPayload<{ include: typeof include }>;
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const leaseMs = 180_000, previewMs = 900_000;
function record(row: Job, at: Date): LifecycleJobRecord {
  return { id: row.id, workspaceId: row.workspaceId, shopId: row.shopId, externalShopId: row.externalShopId, externalShopName: row.externalShopName, externalListingId: row.externalListingId, title: row.title, action: lifecycleAction(row.action), status: row.status, fingerprint: row.fingerprint, requesterName: row.requesterName, before: row.snapshot as unknown as EtsyLifecycleSnapshot, after: row.result as unknown as EtsyLifecycleSnapshot | null, lastError: row.lastError, createdAt: row.createdAt, confirmedAt: row.confirmedAt, canConfirm: row.status === "preview" && row.createdAt.getTime() + previewMs > at.getTime(), canReconcile: row.status === "needs_attention" || row.status === "running" && Boolean(row.leaseExpiresAt && row.leaseExpiresAt <= at), history: row.events.map((event) => ({ id: event.id, event: event.event, actorName: event.actorName, createdAt: event.createdAt, details: event.details as Record<string, unknown> })) };
}
function sameConnection(row: Pick<Job, "connectionId" | "generation" | "externalShopId">, connection: Pick<LifecycleConnection, "connectionId" | "generation" | "externalShopId">) {
  if (row.connectionId !== connection.connectionId || row.generation !== connection.generation || row.externalShopId !== connection.externalShopId) throw new EtsyLifecycleValidationError("connection", "This action belongs to an earlier shop connection. Review the same Etsy shop again.", 409);
}
export function createEtsyLifecycleService(configuration: { database: PrismaClient; withSession: LifecycleWithSession; checkConnection: LifecycleConnectionCheck; now?: () => Date }) {
  const { database, withSession, checkConnection } = configuration;
  const now = () => new Date((configuration.now?.() ?? new Date()).getTime());
  async function source(tx: Prisma.TransactionClient, workspaceId: string, shopId: string, externalListingId: string) {
    const shop = await tx.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true, name: true } });
    if (!shop) throw new EtsyLifecycleValidationError("shopId", "Shop not found in this workspace.", 404);
    const connection = (await publishConnection(tx, workspaceId, shopId)).context;
    const item = await tx.etsyImportItem.findFirst({ where: { workspaceId, externalListingId, batch: { workspaceId, shopId, externalShopId: connection.externalShopId, source: "etsy" } }, include: { batch: true }, orderBy: { batch: { sequence: "desc" } } });
    const link = await tx.etsyExternalListing.findFirst({ where: { workspaceId, shopId, externalShopId: connection.externalShopId, externalListingId } });
    if (!item && !link) throw new EtsyLifecycleValidationError("listingId", "Refresh this shop's catalogue before managing this exact Etsy listing.", 404);
    return { shop, connection, sourceItemId: item?.id ?? null, localListingId: link?.listingId ?? item?.resultListingId ?? null };
  }
  async function job(tx: Prisma.TransactionClient, workspaceId: string, shopId: string, externalListingId: string, id: string) {
    const row = await tx.etsyLifecycleJob.findFirst({ where: { id: lifecycleUuid(id, "jobId"), workspaceId, shopId, externalListingId }, include });
    if (!row) throw new EtsyLifecycleValidationError("jobId", "Saved Etsy action not found for this listing and shop.", 404);
    return row;
  }
  async function event(tx: Prisma.TransactionClient, row: Job | { id: string; workspaceId: string; requesterId: string; requesterName: string }, name: string, details: Record<string, unknown>) {
    await tx.etsyLifecycleEvent.create({ data: { workspaceId: row.workspaceId, jobId: row.id, actorId: row.requesterId, actorName: row.requesterName, event: name, details: json(details), createdAt: now() } });
  }
  async function active(tx: Prisma.TransactionClient, workspaceId: string, shopId: string, externalListingId: string, except?: string) {
    const running = await tx.etsyLifecycleJob.findFirst({ where: { workspaceId, shopId, externalListingId, status: { in: ["running", "needs_attention"] }, ...(except ? { id: { not: except } } : {}) } });
    if (running) throw new EtsyLifecycleValidationError("status", "Reconcile this listing's saved action before preparing another Etsy change.", 409);
  }
  async function guard(actor: WorkspaceActor, workspaceId: string, shopId: string, externalListingId: string, id: string, leaseId: string, reconciliationContext?: LifecycleConnection) {
    return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
      const row = await job(tx, workspaceId, shopId, externalListingId, id);
      if (row.status !== "running" || row.leaseId !== leaseId || !row.leaseExpiresAt || row.leaseExpiresAt <= now()) throw new EtsyLifecycleValidationError("lease", "This saved action is no longer owned by this request. Reconcile it before continuing.", 409);
      const current = await source(tx, workspaceId, shopId, externalListingId);
      if (row.externalShopId !== current.connection.externalShopId) throw new EtsyLifecycleValidationError("connection", "This action belongs to a different Etsy shop.", 409);
      sameConnection(reconciliationContext ?? row, current.connection);
      await tx.etsyLifecycleJob.update({ where: { id }, data: { leaseExpiresAt: new Date(now().getTime() + leaseMs), updatedAt: now() } });
      return { row, current };
    });
  }
  async function result(actor: WorkspaceActor, workspaceId: string, shopId: string, externalListingId: string, id: string) {
    return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => record(await job(tx, workspaceId, shopId, externalListingId, id), now()));
  }
  async function finish(actor: WorkspaceActor, workspaceId: string, shopId: string, externalListingId: string, id: string, leaseId: string, after: EtsyLifecycleSnapshot | null, reconciled: boolean, reconciliationContext?: LifecycleConnection) {
    await guard(actor, workspaceId, shopId, externalListingId, id, leaseId, reconciliationContext);
    return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
      const row = await job(tx, workspaceId, shopId, externalListingId, id);
      if (row.leaseId !== leaseId || row.status !== "running") throw new EtsyLifecycleValidationError("lease", "The saved action changed while its result was checked.", 409);
      await tx.etsyLifecycleJob.update({ where: { id }, data: { status: "completed", result: after === null ? Prisma.DbNull : json(after), confirmedAt: now(), leaseId: null, leaseExpiresAt: null, lastError: null, errorKind: null, updatedAt: now() } });
      await event(tx, row, reconciled ? "reconciled_confirmed" : "provider_confirmed", { action: row.action, externalShopId: row.externalShopId, externalListingId, state: after?.state ?? "deleted", localRecordsRetained: true });
      return record(await job(tx, workspaceId, shopId, externalListingId, id), now());
    });
  }
  async function failure(actor: WorkspaceActor, workspaceId: string, shopId: string, externalListingId: string, id: string, leaseId: string, error: unknown, readOnly = false) {
    return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
      const row = await job(tx, workspaceId, shopId, externalListingId, id);
      if (row.leaseId !== leaseId || row.status !== "running") return record(row, now());
      const kind = error instanceof EtsyLifecycleProviderError ? error.kind : error instanceof EtsyLifecycleValidationError ? "stale" : "outcome_unknown";
      const uncertain = readOnly || ["outcome_unknown", "preservation"].includes(kind);
      const message = error instanceof EtsyLifecycleProviderError || error instanceof EtsyLifecycleValidationError ? error.message : "The action could not be confirmed. Reconcile its saved result with Etsy before continuing.";
      await tx.etsyLifecycleJob.update({ where: { id }, data: { status: uncertain ? "needs_attention" : "requires_review", leaseId: null, leaseExpiresAt: null, lastError: message, errorKind: kind, updatedAt: now() } });
      await event(tx, row, readOnly ? "reconciliation_unconfirmed" : "action_unconfirmed", { kind, action: row.action, externalListingId });
      return record(await job(tx, workspaceId, shopId, externalListingId, id), now());
    });
  }
  return {
    async get(actor: WorkspaceActor, workspaceId: string, shopId: string, externalListingId: string) {
      lifecycleExternalId(externalListingId);
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
        if (!await tx.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true } })) throw new EtsyLifecycleValidationError("shopId", "Shop not found in this workspace.", 404);
        const rows = await tx.etsyLifecycleJob.findMany({ where: { workspaceId, shopId, externalListingId }, include, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 30 });
        return { jobs: rows.map((row) => record(row, now())) };
      });
    },
    async preview(actor: WorkspaceActor, workspaceId: string, shopId: string, externalListingId: string, value: unknown) {
      lifecycleExternalId(externalListingId); const input = lifecycleFields(value, ["action", "requestKey"]), action = lifecycleAction(input.action), requestKey = lifecycleUuid(input.requestKey, "requestKey");
      const previous = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
        const prior = await tx.etsyLifecycleJob.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, include });
        if (prior) { if (prior.shopId !== shopId || prior.externalListingId !== externalListingId || prior.action !== action) throw new EtsyLifecycleValidationError("requestKey", "This preview key belongs to another action.", 409); return record(prior, now()); }
        await active(tx, workspaceId, shopId, externalListingId); return null;
      });
      if (previous) return previous;
      const context = await checkConnection(actor, workspaceId, shopId, lifecyclePurpose(action));
      const target = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => source(tx, workspaceId, shopId, externalListingId)); sameConnection(context, target.connection);
      const snapshot = await withSession(actor, workspaceId, shopId, context, "read", (session) => session.read(externalListingId));
      if (!snapshot) throw new EtsyLifecycleValidationError("listingId", "This Etsy listing is no longer available. Refresh the catalogue.", 409);
      const issue = lifecycleEligibility(snapshot, action, now()); if (issue) throw new EtsyLifecycleValidationError("state", issue, 409);
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
        const prior = await tx.etsyLifecycleJob.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, include });
        if (prior) { if (prior.shopId !== shopId || prior.externalListingId !== externalListingId || prior.action !== action) throw new EtsyLifecycleValidationError("requestKey", "This preview key belongs to another action.", 409); return record(prior, now()); }
        await active(tx, workspaceId, shopId, externalListingId); const current = await source(tx, workspaceId, shopId, externalListingId); sameConnection(context, current.connection);
        const person = await getVerifiedWorkspaceActor(tx, actor), id = randomUUID(), at = now();
        const saved = await tx.etsyLifecycleJob.create({ data: { id, workspaceId, shopId, externalShopId: context.externalShopId, externalShopName: context.externalShopName, externalListingId, title: snapshot.title, action, status: "preview", sourceItemId: target.sourceItemId, localListingId: target.localListingId, connectionId: context.connectionId, generation: context.generation, snapshot: json(snapshot), fingerprint: lifecycleHash({ action, snapshot: snapshot.fingerprint, context }), requestKey, requesterId: person.id, requesterName: person.name, createdAt: at, updatedAt: at }, include });
        await event(tx, saved, "previewed", { action, state: snapshot.state, externalShopId: context.externalShopId, externalListingId });
        return record(await job(tx, workspaceId, shopId, externalListingId, id), now());
      });
    },
    async cancel(actor: WorkspaceActor, workspaceId: string, shopId: string, externalListingId: string, id: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => { const row = await job(tx, workspaceId, shopId, externalListingId, id); if (row.status === "cancelled") return record(row, now()); if (row.status !== "preview") throw new EtsyLifecycleValidationError("status", "Only an unconfirmed preview can be cancelled.", 409); await tx.etsyLifecycleJob.update({ where: { id }, data: { status: "cancelled", updatedAt: now() } }); await event(tx, row, "cancelled", { marketplaceRequests: 0 }); return record(await job(tx, workspaceId, shopId, externalListingId, id), now()); });
    },
    async confirm(actor: WorkspaceActor, workspaceId: string, shopId: string, externalListingId: string, id: string, value: unknown) {
      const input = lifecycleFields(value, ["fingerprint", "confirmed", "confirmationTitle", "confirmationShop"]);
      const prepared = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => job(tx, workspaceId, shopId, externalListingId, id));
      if (input.confirmed !== true || input.fingerprint !== prepared.fingerprint) throw new EtsyLifecycleValidationError("confirmed", "Confirm the exact saved listing action and shop.");
      if (prepared.action === "delete" && (input.confirmationTitle !== prepared.title || input.confirmationShop !== prepared.externalShopName)) throw new EtsyLifecycleValidationError("confirmationTitle", "Confirm the named listing and shop before permanent deletion.");
      if (["completed", "running", "needs_attention"].includes(prepared.status)) return result(actor, workspaceId, shopId, externalListingId, id);
      const context = await checkConnection(actor, workspaceId, shopId, lifecyclePurpose(lifecycleAction(prepared.action))); sameConnection(prepared, context);
      const claimed = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
        const row = await job(tx, workspaceId, shopId, externalListingId, id);
        if (["running", "completed", "needs_attention"].includes(row.status)) return { row, leaseId: null };
        if (row.status !== "preview" || row.createdAt.getTime() + previewMs <= now().getTime()) throw new EtsyLifecycleValidationError("status", "Prepare a fresh listing preview before confirming this action.", 409);
        await active(tx, workspaceId, shopId, externalListingId, id); const current = await source(tx, workspaceId, shopId, externalListingId); sameConnection(row, current.connection);
        const leaseId = randomUUID(); await tx.etsyLifecycleJob.update({ where: { id }, data: { status: "running", leaseId, leaseExpiresAt: new Date(now().getTime() + leaseMs), writeAttemptedAt: now(), updatedAt: now() } }); await event(tx, row, "confirmed_by_owner", { action: row.action, externalListingId, externalShopId: row.externalShopId }); return { row, leaseId };
      });
      if (!claimed.leaseId) return result(actor, workspaceId, shopId, externalListingId, id);
      const leaseId = claimed.leaseId;
      try {
        const after = await withSession(actor, workspaceId, shopId, context, lifecyclePurpose(lifecycleAction(claimed.row.action)), (session) => session.apply(externalListingId, lifecycleAction(claimed.row.action), claimed.row.snapshot as unknown as EtsyLifecycleSnapshot), () => guard(actor, workspaceId, shopId, externalListingId, id, leaseId).then(() => {}));
        return await finish(actor, workspaceId, shopId, externalListingId, id, leaseId, after, false);
      } catch (error) { return failure(actor, workspaceId, shopId, externalListingId, id, leaseId, error); }
    },
    async reconcile(actor: WorkspaceActor, workspaceId: string, shopId: string, externalListingId: string, id: string) {
      const context = await checkConnection(actor, workspaceId, shopId, "read");
      const claimed = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
        const row = await job(tx, workspaceId, shopId, externalListingId, id);
        if (row.status === "completed") return { row, leaseId: null };
        if (row.status !== "needs_attention" && !(row.status === "running" && row.leaseExpiresAt && row.leaseExpiresAt <= now())) throw new EtsyLifecycleValidationError("status", "This action does not need reconciliation, or another request is still checking it.", 409);
        if (row.externalShopId !== context.externalShopId) throw new EtsyLifecycleValidationError("connection", "Reconnect the original Etsy shop before checking this action.", 409);
        const leaseId = randomUUID(); await tx.etsyLifecycleJob.update({ where: { id }, data: { status: "running", leaseId, leaseExpiresAt: new Date(now().getTime() + leaseMs), updatedAt: now() } }); await event(tx, row, "reconciliation_requested", { readOnly: true }); return { row, leaseId };
      });
      if (!claimed.leaseId) return result(actor, workspaceId, shopId, externalListingId, id);
      const leaseId = claimed.leaseId;
      try {
        const after = await withSession(actor, workspaceId, shopId, context, "read", (session) => session.read(externalListingId), () => guard(actor, workspaceId, shopId, externalListingId, id, leaseId, context).then(() => {}));
        const before = claimed.row.snapshot as unknown as EtsyLifecycleSnapshot;
        const applied = claimed.row.action === "delete" ? after === null : after?.state === (claimed.row.action === "activate" ? "active" : "inactive") && after.contentHash === before.contentHash;
        if (applied) return await finish(actor, workspaceId, shopId, externalListingId, id, leaseId, after, true, context);
        if (!after || after.fingerprint !== before.fingerprint) throw new EtsyLifecycleProviderError("preservation");
        return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => { const row = await job(tx, workspaceId, shopId, externalListingId, id); if (row.leaseId !== leaseId) throw new EtsyLifecycleValidationError("lease", "Another request owns this reconciliation.", 409); await tx.etsyLifecycleJob.update({ where: { id }, data: { status: "requires_review", leaseId: null, leaseExpiresAt: null, lastError: "Etsy still has the reviewed state. No write was sent during this check. Prepare a new preview before trying again.", errorKind: "not_applied", updatedAt: now() } }); await event(tx, row, "reconciled_not_applied", { readOnly: true }); return record(await job(tx, workspaceId, shopId, externalListingId, id), now()); });
      } catch (error) { return failure(actor, workspaceId, shopId, externalListingId, id, leaseId, error, true); }
    },
  };
}
