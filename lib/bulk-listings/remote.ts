import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { withWorkspaceAccess, WorkspaceAccessError } from "@/lib/workspaces/access";
import { createEtsySyncService } from "@/lib/etsy-sync/service";
import { createEtsySyncWorker } from "@/lib/etsy-sync/worker";
import { reviewRecord, syncReview } from "@/lib/etsy-sync/data";
import { EtsySyncValidationError, syncDecisions, syncValueHash, type EtsySyncConnectionCheck, type EtsySyncJobRecord, type EtsySyncWithSession } from "@/lib/etsy-sync/policy";
import { assertBulkLaunch, type BulkLaunchCheck } from "./gate";
import { BULK_FIELDS, BulkListingError, type BulkRemoteAdapter, type BulkRemoteResult, type BulkRemoteSnapshot } from "./policy";

function remoteResult(job: EtsySyncJobRecord): BulkRemoteResult {
  const uncertain = job.items.some((item) => !["confirmed", "local_saved"].includes(item.status) && item.errorKind === "outcome_unknown");
  const stale = job.items.some((item) => item.status === "requires_review" || ["stale_review", "approval_changed", "remote_changed", "identity_changed"].includes(item.errorKind ?? ""));
  const status = job.status === "completed" ? "applied" : uncertain ? "uncertain" : stale ? "requires_review" : job.status === "queued" || job.status === "running" ? job.status : "failed";
  return { status, syncJobId: job.id, externalListingId: job.externalListingId, externalShopName: job.externalShopName, confirmed: job.confirmed, items: job.items, history: job.history, message: status === "applied" ? "Etsy confirmed the selected fields. Original values and its listing reference remain in the retained sync history." : status === "uncertain" ? "Check Etsy outcome before retrying. A timeout is not a confirmed failure." : status === "requires_review" ? "The reviewed values or authority changed. Open a fresh preview; the newer edit is preserved." : status === "failed" ? "The saved update needs attention. Retry only this failed item after resolving its blocker." : "The exact reviewed fields are queued in the existing publishing worker." };
}

function parsedSnapshot(value: BulkRemoteSnapshot) {
  if (!value || typeof value !== "object" || typeof value.reviewId !== "string" || typeof value.fingerprint !== "string" || !/^[a-f0-9]{64}$/u.test(value.fingerprint) || !Array.isArray(value.decisions) || typeof value.shopId !== "string") throw new BulkListingError("preview", "Open the saved Etsy batch preview before applying it.", 409);
  return { ...value, decisions: syncDecisions(value.decisions) };
}

export function createBulkRemoteAdapter(configuration: { database: PrismaClient; withSession: EtsySyncWithSession; checkConnection?: EtsySyncConnectionCheck; now?: () => Date; launchCheck?: BulkLaunchCheck }): BulkRemoteAdapter {
  const { database } = configuration, launchCheck = configuration.launchCheck ?? assertBulkLaunch;
  const sync = createEtsySyncService(configuration);
  const worker = createEtsySyncWorker({ ...configuration, bulkLaunchCheck: launchCheck });
  const checkLaunch = (actor: Parameters<BulkRemoteAdapter["preview"]>[0], workspaceId: string, shopId: string) => withWorkspaceAccess(database, actor, workspaceId, "manage", (tx, access) => launchCheck(tx, access, shopId));
  const adapter: BulkRemoteAdapter = {
    async preview(actor, workspaceId, listingId, fields, requestKey) {
      if (!fields.length || fields.some((field) => !(BULK_FIELDS as readonly string[]).includes(field))) throw new BulkListingError("fields", "Choose supported buyer-facing copy fields.");
      // A check persists only a remote comparison. It never changes the draft,
      // catalogue or marketplace listing values.
      await sync.check(actor, workspaceId, listingId, { requestKey });
      const review = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
        const row = await tx.etsySyncReview.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (!row || row.listingId !== listingId) throw new BulkListingError("preview", "This remote comparison belongs to another listing.", 409);
        return reviewRecord(await syncReview(tx, workspaceId, listingId, row.id));
      });
      const selected = review.fields.filter((field) => fields.includes(field.field as typeof fields[number])), exclusions: string[] = [];
      for (const field of selected) {
        if (!field.available) exclusions.push(field.reason ?? `${field.fieldKey}: Etsy could not confirm the current field.`);
        if (["conflict", "no_baseline", "remote_changed"].includes(field.classification)) exclusions.push(`${field.fieldKey}: resolve its ${field.classification.replaceAll("_", " ")} comparison in Sync conflicts before including it in bulk work.`);
      }
      const changed = selected.filter((field) => syncValueHash(field.local) !== syncValueHash(field.remote));
      if (!changed.length) exclusions.push("The selected fields already match Etsy. No marketplace write is needed.");
      const decisions = changed.map((field) => ({ fieldKey: field.fieldKey, choice: "keep_local" as const }));
      let approvalId: string | null = null;
      if (decisions.length && !exclusions.length) {
        const preview = await sync.preview(actor, workspaceId, listingId, { reviewId: review.id, fingerprint: review.fingerprint, decisions });
        for (const effect of preview.effects) if (effect.error) exclusions.push(effect.error);
        approvalId = preview.effects.find((effect) => effect.approvalId)?.approvalId ?? null;
      }
      const shopId = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => (await tx.etsySyncReview.findUniqueOrThrow({ where: { id: review.id }, select: { shopId: true } })).shopId);
      try { await checkLaunch(actor, workspaceId, shopId); }
      catch (error) { if (error instanceof WorkspaceAccessError || error instanceof EtsySyncValidationError) exclusions.push(error.message); else throw error; }
      return { snapshot: { reviewId: review.id, fingerprint: review.fingerprint, decisions, shopId, externalShopId: review.externalShopId, externalListingId: review.externalListingId, approvalId }, changes: selected.map((field) => ({ field: field.fieldKey, before: field.remote, after: field.local })), exclusions: [...new Set(exclusions)] };
    },
    async apply(actor, workspaceId, listingId, value, requestKey) {
      const snapshot = parsedSnapshot(value);
      await checkLaunch(actor, workspaceId, snapshot.shopId);
      const result = await sync.apply(actor, workspaceId, listingId, { reviewId: snapshot.reviewId, fingerprint: snapshot.fingerprint, decisions: snapshot.decisions, requestKey, confirmed: true });
      return remoteResult(result.job);
    },
    async inspect(actor, workspaceId, syncJobId) { return remoteResult((await sync.job(actor, workspaceId, syncJobId)).job); },
    async resume(actor, workspaceId, syncJobId, operation, requestKey) {
      const before = await sync.job(actor, workspaceId, syncJobId);
      if (["completed", "queued", "running"].includes(before.job.status)) return remoteResult(before.job);
      if (operation === "reconcile") {
        await worker.reconcile(actor, workspaceId, syncJobId);
        return remoteResult((await sync.job(actor, workspaceId, syncJobId)).job);
      }
      if (remoteResult(before.job).status === "uncertain") throw new BulkListingError("outcome", "Check Etsy outcome before retrying an uncertain update.", 409);
      await checkLaunch(actor, workspaceId, before.job.shopId);
      return remoteResult((await sync.retry(actor, workspaceId, syncJobId, { requestKey })).job);
    },
  };
  async function checked<T>(work: () => Promise<T>) {
    try { return await work(); }
    catch (error) { if (error instanceof EtsySyncValidationError) throw new BulkListingError(error.field, error.message, error.status); throw error; }
  }
  return {
    preview: (...args) => checked(() => adapter.preview(...args)),
    apply: (...args) => checked(() => adapter.apply(...args)),
    inspect: (...args) => checked(() => adapter.inspect(...args)),
    resume: (...args) => checked(() => adapter.resume(...args)),
  };
}
