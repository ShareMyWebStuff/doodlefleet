import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { isBuyerProofRender } from "@/lib/buyer-proofs/render-settings";
import type { OperationalAlertSource } from "./policy";

type Source = OperationalAlertSource;
type Filter = { subjectType: string; subjectId: string };
const failedJobs = ["failed", "partial", "needs_attention", "needs_reconciliation", "held", "blocked"];
const activeJobs = ["queued", "running"];
const confirmedItems = ["confirmed", "local_saved", "requires_review"];
const lostCredentials = ["reconnect_required", "expired", "revoked"];
function jobState(status: string): Source["state"] { return failedJobs.includes(status) ? "open" : activeJobs.includes(status) ? "recovering" : "resolved"; }
function base(workspaceId: string) { return `/workspaces/${encodeURIComponent(workspaceId)}`; }
function part(value: string) { return encodeURIComponent(value); }
function source(input: Pick<Source, "sourceKey" | "type" | "subjectType" | "subjectId" | "ownerId" | "lastAttemptAt" | "actionLabel" | "href" | "state"> & Partial<Source>): Source {
  return { version: null, shopId: null, orderId: null, lineId: null, ...input };
}
function expiryState(row: { status: string; lastSuccessfulCheck: Date | null; operationId: string | null; operationExpiresAt: Date | null }, at: Date): Source["state"] {
  if (lostCredentials.includes(row.status)) return "open";
  if (row.operationId && row.operationExpiresAt && row.operationExpiresAt <= at) return "open";
  // An in-flight reconnect/check is recovery, not proof that credentials work.
  if (row.status === "pending" || row.operationId) return "recovering";
  return "resolved";
}

/** A read-only projection of authoritative workflows. Never copy their error
 * messages, buyer input, snapshots, tokens, signed URLs or free-form titles.
 * Recovering sources preserve an existing occurrence but create no new alert.
 * The optional filter supports fresh per-record permission checks efficiently. */
export async function collectAlertSources(tx: Prisma.TransactionClient, workspaceId: string, at = new Date(), filter?: Filter): Promise<Source[]> {
  const workspace = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { ownerId: true } });
  if (!workspace) return [];
  const ownerId = workspace.ownerId, path = base(workspaceId), result: Source[] = [];
  const includes = (type: string) => !filter || filter.subjectType === type;
  const id = filter ? { id: filter.subjectId } : {};

  if (includes("render") || includes("buyer_proof_render")) {
    const rows = await tx.artworkRender.findMany({ where: { workspaceId, ...id }, select: {
      id: true, inputVersionId: true, settings: true, status: true, updatedAt: true,
      jobs: { select: { job: { select: { id: true, requesterId: true, createdAt: true } } }, orderBy: { jobId: "asc" } },
      retries: { select: { actorId: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
    } });
    for (const row of rows) {
      if (isBuyerProofRender(row.settings)) {
        if (!includes("buyer_proof_render")) continue;
        const proof = await tx.buyerProofVersion.findFirst({ where: { workspaceId, OR: [{ productionRenderId: row.id }, { previewRenderId: row.id }] }, select: {
          id: true, lineId: true, orderId: true, requesterId: true, state: { select: { currentVersionId: true } },
        } });
        if (!proof) continue;
        const order = await tx.order.findFirst({ where: { workspaceId, id: proof.orderId }, select: { shopId: true } });
        result.push(source({ sourceKey: `render:${row.id}`, type: "render_failed", subjectType: "buyer_proof_render", subjectId: row.id,
          version: proof.id, shopId: order?.shopId ?? null, orderId: proof.orderId, lineId: proof.lineId,
          ownerId: row.retries[0]?.actorId ?? proof.requesterId, lastAttemptAt: row.updatedAt,
          actionLabel: "Review private proof render", href: `${path}/proofs/${part(proof.lineId)}`,
          state: proof.state.currentVersionId === proof.id ? jobState(row.status) : "resolved" }));
        continue;
      }
      if (!includes("render")) continue;
      const job = [...row.jobs].sort((a, b) => a.job.createdAt.getTime() - b.job.createdAt.getTime() || a.job.id.localeCompare(b.job.id))[0]?.job;
      if (!job) continue;
      result.push(source({ sourceKey: `render:${row.id}`, type: "render_failed", subjectType: "render", subjectId: row.id,
        version: row.inputVersionId, ownerId: row.retries[0]?.actorId ?? job.requesterId, lastAttemptAt: row.updatedAt,
        actionLabel: row.status === "failed" ? "Review failed render" : row.status === "completed" ? "Open render result" : "Check render progress",
        href: `${path}/jobs/${part(job.id)}`, state: jobState(row.status) }));
    }
  }
  if (includes("etsy_sync")) {
    const rows = await tx.etsySyncJob.findMany({ where: { workspaceId, ...id }, select: {
      id: true, status: true, shopId: true, reviewId: true, requesterId: true, updatedAt: true,
      items: { select: { status: true, errorKind: true, writeAttemptedAt: true } },
    } });
    for (const row of rows) {
      const uncertain = row.items.some((item) => !confirmedItems.includes(item.status) && (item.errorKind?.includes("unknown") || item.errorKind?.includes("uncertain") || item.status === "needs_reconciliation" || (item.writeAttemptedAt !== null && activeJobs.includes(item.status))));
      result.push(source({ sourceKey: `etsy_sync:${row.id}`, type: "sync_failed", subjectType: "etsy_sync", subjectId: row.id,
        version: row.reviewId, shopId: row.shopId, ownerId: row.requesterId, lastAttemptAt: row.updatedAt,
        actionLabel: uncertain ? "Check Etsy outcome" : row.status === "completed" ? "Open sync result" : "Review sync recovery",
        href: `${path}/sync-jobs/${part(row.id)}`, state: jobState(row.status) }));
    }
  }
  if (includes("etsy_publish")) {
    const rows = await tx.etsyPublishJob.findMany({ where: { workspaceId, ...id }, select: {
      id: true, status: true, phase: true, shopId: true, signoffId: true, requesterId: true, updatedAt: true, errorKind: true,
      createAttemptedAt: true, externalListingId: true, activationAttemptedAt: true,
    } });
    for (const row of rows) {
      const uncertain = row.phase === "reconciling" || row.errorKind?.includes("unknown") || row.errorKind?.includes("uncertain") || (row.createAttemptedAt !== null && !row.externalListingId) || row.activationAttemptedAt !== null && row.status !== "published";
      result.push(source({ sourceKey: `etsy_publish:${row.id}`, type: "sync_failed", subjectType: "etsy_publish", subjectId: row.id,
        version: row.signoffId, shopId: row.shopId, ownerId: row.requesterId, lastAttemptAt: row.updatedAt,
        actionLabel: uncertain ? "Check Etsy outcome" : row.status === "published" ? "Open publication result" : "Review publishing recovery",
        href: `${path}/publishing/${part(row.id)}`, state: jobState(row.status) }));
    }
  }
  if (includes("etsy_receipt")) {
    const rows = await tx.etsyReceiptJob.findMany({ where: { workspaceId, ...id }, select: { id: true, status: true, shopId: true, requesterId: true, updatedAt: true } });
    for (const row of rows) result.push(source({ sourceKey: `etsy_receipt:${row.id}`, type: "sync_failed", subjectType: "etsy_receipt", subjectId: row.id,
      shopId: row.shopId, ownerId: row.requesterId, lastAttemptAt: row.updatedAt, actionLabel: row.status === "completed" ? "Open receipt reconciliation" : "Review receipt reconciliation",
      href: `${path}/orders/jobs/${part(row.id)}`, state: jobState(row.status) }));
  }
  if (includes("etsy_connection")) {
    const rows = await tx.etsyShopConnection.findMany({ where: { workspaceId, ...(filter ? { shopId: filter.subjectId } : {}) }, select: {
      shopId: true, status: true, generation: true, lastCheckAt: true, lastSuccessfulCheck: true, operationId: true, operationExpiresAt: true,
    } });
    for (const row of rows) {
      const attempt = await tx.etsyOAuthAttempt.findFirst({ where: { workspaceId, shopId: row.shopId }, select: { status: true, expiresAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
      const expiredConsent = row.status !== "connected" && attempt && ["pending", "processing", "candidate", "confirming"].includes(attempt.status) && attempt.expiresAt <= at;
      result.push(source({ sourceKey: `etsy_connection:${row.shopId}:${row.lastSuccessfulCheck?.toISOString() ?? "none"}`, type: "connection_expired", subjectType: "etsy_connection", subjectId: row.shopId,
        version: String(row.generation), shopId: row.shopId, ownerId, lastAttemptAt: row.lastCheckAt, actionLabel: "Review Etsy connection",
        href: `${path}/shops/${part(row.shopId)}/connections`, state: expiredConsent ? "open" : expiryState(row, at) }));
    }
  }
  if (includes("supplier_connection")) {
    const rows = await tx.supplierAccountConnection.findMany({ where: { workspaceId, ...id }, select: {
      id: true, status: true, generation: true, lastCheckAt: true, lastSuccessfulCheck: true, operationId: true, operationExpiresAt: true,
      shops: { select: { shopId: true }, orderBy: { shopId: "asc" }, take: 1 },
    } });
    for (const row of rows) {
      const shopId = row.shops[0]?.shopId ?? null;
      result.push(source({ sourceKey: `supplier_connection:${row.id}:${row.lastSuccessfulCheck?.toISOString() ?? "none"}`, type: "connection_expired", subjectType: "supplier_connection", subjectId: row.id,
        version: String(row.generation), shopId, ownerId, lastAttemptAt: row.lastCheckAt, actionLabel: "Review supplier connection",
        href: shopId ? `${path}/shops/${part(shopId)}/connections/printshrimp` : `${path}/connections`, state: expiryState(row, at) }));
    }
  }
  if (includes("approval")) {
    const rows = await tx.approvalRequest.findMany({ where: { workspaceId, ...id }, select: { id: true, status: true, approverId: true, titleVersion: true, dueDate: true, updatedAt: true } });
    const today = at.toISOString().slice(0, 10);
    for (const row of rows) result.push(source({ sourceKey: `approval:${row.id}`, type: "approval_overdue", subjectType: "approval", subjectId: row.id,
      version: String(row.titleVersion), ownerId: row.approverId, lastAttemptAt: row.updatedAt, actionLabel: "Review exact approval",
      href: `${path}/approvals/${part(row.id)}`, state: row.status === "pending" && row.dueDate.toISOString().slice(0, 10) < today ? "open" : "resolved" }));
  }
  if (includes("readiness_hold")) {
    const rows = await tx.orderReadinessHold.findMany({ where: { workspaceId, ...id }, select: {
      id: true, status: true, orderId: true, lineId: true, assigneeId: true, updatedAt: true, sourceFingerprint: true,
      order: { select: { shopId: true } }, events: { where: { event: "resolved" }, orderBy: { sequence: "desc" }, take: 1, select: { sequence: true } },
    } });
    for (const row of rows) result.push(source({ sourceKey: `readiness_hold:${row.id}:${row.events[0]?.sequence.toString() ?? "initial"}`, type: "fulfilment_hold", subjectType: "readiness_hold", subjectId: row.id,
      version: row.sourceFingerprint, shopId: row.order.shopId, orderId: row.orderId, lineId: row.lineId, ownerId: row.assigneeId ?? ownerId, lastAttemptAt: row.updatedAt,
      actionLabel: "Review affected line hold", href: `${path}/orders/${part(row.orderId)}#hold-${part(row.id)}`, state: row.status === "open" ? "open" : "resolved" }));
  }
  if (includes("supplier_submission") || includes("supplier_payment")) {
    const rows = await tx.supplierSubmissionIntent.findMany({ where: { workspaceId, ...id }, select: {
      id: true, status: true, orderId: true, shopId: true, requesterId: true, snapshotHash: true, updatedAt: true, sendStartedAt: true,
      supplierOrderId: true, paymentStatus: true, lastCheckedAt: true,
      events: { where: { event: "supplier_confirmed", data: { path: ["paymentStatus"], equals: "paid" } }, select: { id: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
    } });
    for (const row of rows) {
      if (includes("supplier_submission")) result.push(source({ sourceKey: `supplier_submission:${row.id}`, type: "fulfilment_hold", subjectType: "supplier_submission", subjectId: row.id,
        version: row.snapshotHash, shopId: row.shopId, orderId: row.orderId, ownerId: row.requesterId, lastAttemptAt: row.lastCheckedAt ?? row.updatedAt,
        actionLabel: row.sendStartedAt ? "Check supplier outcome" : "Review supplier release hold", href: `${path}/orders/${part(row.orderId)}/submit`, state: jobState(row.status) }));
      if (includes("supplier_payment")) {
        const funding = await tx.supplierShopFulfilment.findFirst({ where: { workspaceId, shopId: row.shopId }, select: { fallbackOwnerId: true } });
        // Acceptance and payment are distinct PP034 facts. Surface its existing
        // manual-payment next action without manufacturing a readiness hold.
        const state = row.status === "submitted" ? row.paymentStatus === "paid" ? "resolved" : "open" : row.supplierOrderId && activeJobs.includes(row.status) ? "recovering" : "resolved";
        result.push(source({ sourceKey: `supplier_payment:${row.id}:${row.events[0]?.id ?? "initial"}`, type: "fulfilment_hold", subjectType: "supplier_payment", subjectId: row.id,
          version: row.snapshotHash, shopId: row.shopId, orderId: row.orderId, ownerId: funding?.fallbackOwnerId ?? ownerId,
          lastAttemptAt: row.lastCheckedAt ?? row.updatedAt, actionLabel: "Review supplier payment", href: `${path}/orders/${part(row.orderId)}/submit`, state }));
      }
    }
  }
  if (includes("etsy_dispatch")) {
    const rows = await tx.etsyDispatchIntent.findMany({ where: { workspaceId, ...id }, select: { id: true, status: true, orderId: true, shopId: true, requesterId: true, fingerprint: true, updatedAt: true, sendStartedAt: true } });
    for (const row of rows) result.push(source({ sourceKey: `etsy_dispatch:${row.id}`, type: "fulfilment_hold", subjectType: "etsy_dispatch", subjectId: row.id,
      version: row.fingerprint, shopId: row.shopId, orderId: row.orderId, ownerId: row.requesterId, lastAttemptAt: row.updatedAt,
      actionLabel: row.sendStartedAt && row.status !== "confirmed" ? "Check Etsy outcome" : "Review shipment hold", href: `${path}/orders/${part(row.orderId)}/tracking`, state: jobState(row.status) }));
  }
  return result.sort((a, b) => a.sourceKey.localeCompare(b.sourceKey));
}
