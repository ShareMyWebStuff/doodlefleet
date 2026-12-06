import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { getOrderCancellationAccess } from "@/lib/order-cancellations/access";
import { getCustomerCaseAccess, getCustomerCaseInTransaction } from "@/lib/customer-cases/access";
import { validateTaskDate } from "@/lib/workspaces/task-policy";
import { getOrderRefundSummary, orderRefundEvent, orderRefundMutationSource, refundDetail, refundInclude, refundJson, refundRevisionInclude, refundRevisionRecord, refundRetry } from "./data";
import { OrderRefundError, REFUND_APPROVAL_SUBJECT, refundCurrency, refundFields as fields, refundHash as hash, refundInteger as integer, refundText as text, refundTime, refundUuid as uuid, type RefundSnapshot } from "./policy";

type Tx = Prisma.TransactionClient;
function purchasedQuantity(line: { originalSnapshot: Prisma.JsonValue }) {
  const quantity = (line.originalSnapshot as { quantity?: unknown } | null)?.quantity;
  return typeof quantity === "number" && Number.isSafeInteger(quantity) && quantity >= 0 ? quantity : 0;
}
async function approvers(tx: Tx, wid: string) {
  const workspace = await tx.workspace.findUniqueOrThrow({ where: { id: wid }, include: { owner: true } }), owner = await getVerifiedWorkspaceActor(tx, workspace.owner);
  return [{ id: owner.id, name: owner.name }, ...(await tx.workspaceMembership.findMany({ where: { workspaceId: wid, role: "reviewer", user: { emailVerified: true, banned: false, role: { in: ["seller", "admin"] } } }, include: { user: { select: { id: true, name: true } } }, orderBy: { userId: "asc" } })).map((row) => row.user)];
}
async function finishTask(tx: Tx, taskId: string, actor: { id: string; name: string }, evidence: string, at: Date) {
  const task = await tx.workspaceTask.findUniqueOrThrow({ where: { id: taskId } }); if (task.status === "completed") return;
  const version = task.version + 1;
  await tx.workspaceTask.update({ where: { id: taskId }, data: { status: "completed", version, nextAction: null, updatedAt: at } });
  await tx.workspaceTaskCompletion.create({ data: { taskId, taskVersion: version, actorId: actor.id, actorName: actor.name, evidence, createdAt: at } });
  await tx.workspaceTaskEvent.create({ data: { taskId, event: "completed", actorId: actor.id, actorName: actor.name, details: { source: REFUND_APPROVAL_SUBJECT, decisionRequiresExactReview: true, moneyMoved: false }, createdAt: at } });
}
function requireOwner(access: { role: string }) { if (access.role !== "owner") throw new WorkspaceAccessError(403, "Only the workspace owner can attest to an external refund outcome or reconcile its financial evidence."); }
function checkedBalance(balance: Awaited<ReturnType<typeof getOrderRefundSummary>>["balance"], amount: number) {
  if (balance.blockers.length || balance.availableMinor === null || amount > balance.availableMinor) throw new OrderRefundError("amountMinor", balance.blockers[0] ?? "This refund exceeds the unreserved amount remaining from the original payment.", 409);
}

export function createOrderRefundService(configuration: { database: PrismaClient; now?: () => Date }) {
  const { database } = configuration;
  function now() { const date = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(date.getTime())) throw new OrderRefundError("time", "Use a valid server clock."); return date; }
  async function scoped<T>(actor: WorkspaceActor, wid: string, work: (tx: Tx, at: Date) => Promise<T>) {
    return database.$transaction(async (tx) => { await lockWorkspace(tx, wid); await getVerifiedWorkspaceActor(tx, actor); await getWorkspaceAccess(tx, actor, wid); const at = now(); await orderRefundMutationSource(tx, wid, actor.id, at); return work(tx, at); });
  }
  async function detail(tx: Tx, actor: WorkspaceActor, wid: string, orderId: string, at: Date) {
    const scope = await getOrderCancellationAccess(tx, actor, wid, orderId, at), view = await refundDetail(tx, wid, orderId, scope.access);
    const purchasedLines = await tx.etsyOrderTransaction.findMany({ where: { workspaceId: wid, receiptId: scope.receipt.id }, select: { id: true, transactionId: true, sku: true, title: true, quantity: true, originalSnapshot: true }, orderBy: [{ transactionId: "asc" }, { id: "asc" }] });
    const lines = purchasedLines.map((line) => ({ id: line.id, transactionId: line.transactionId, sku: line.sku, title: line.title, quantity: purchasedQuantity(line), currentQuantity: line.quantity }));
    let canReadCases = scope.access.role === "owner";
    if (!canReadCases) try { await getCustomerCaseAccess(tx, actor, wid, scope.order.shopId, at); canReadCases = true; } catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; }
    const cases = canReadCases ? await tx.customerCase.findMany({ where: { workspaceId: wid, shopId: scope.order.shopId, orderId }, select: { id: true, title: true, status: true }, orderBy: [{ createdAt: "desc" }, { id: "asc" }] }) : [];
    return { ...view, order: { ...view.order, lines }, lines, cases, approvers: scope.access.role === "owner" ? await approvers(tx, wid) : [{ id: scope.owner.id, name: scope.owner.name }] };
  }
  async function reviewContext(tx: Tx, actor: WorkspaceActor, wid: string, orderId: string, revisionId: string, at: Date) {
    const person = await getVerifiedWorkspaceActor(tx, actor), access = await getWorkspaceAccess(tx, person, wid), revision = await tx.orderRefundRevision.findFirst({ where: { id: uuid(revisionId, "revisionId"), workspaceId: wid, refund: { orderId } }, include: { ...refundRevisionInclude, refund: true } });
    if (!revision) throw new WorkspaceAccessError(404, "Refund review not found.");
    const workspace = await tx.workspace.findUniqueOrThrow({ where: { id: wid }, include: { owner: true } }), owner = await getVerifiedWorkspaceActor(tx, workspace.owner), approval = revision.approval;
    if (access.role === "owner" || access.role === "operator") await getOrderCancellationAccess(tx, person, wid, orderId, at);
    else if (access.role !== "reviewer" || approval?.approverId !== person.id || approval.authorizedById !== owner.id || !approval.authorizedAt) throw new WorkspaceAccessError(403, "Only the named, explicitly authorised Reviewer can inspect this exact refund proposal.");
    const named = approval?.approverId === person.id && (access.role === "owner" || access.role === "reviewer" && approval.authorizedById === owner.id && Boolean(approval.authorizedAt));
    const snapshot = revision.snapshot as unknown as RefundSnapshot;
    if (hash(snapshot) !== revision.snapshotHash) throw new OrderRefundError("snapshotHash", "The retained refund snapshot failed its integrity check.", 409);
    const balance = (await getOrderRefundSummary(tx, wid, orderId)).balance, shop = await tx.shop.findFirstOrThrow({ where: { id: revision.refund.shopId, workspaceId: wid }, select: { name: true } });
    return { actor: person, access, owner, revision, approval, balance, order: { id: orderId, shopId: revision.refund.shopId, shopName: shop.name, receiptId: snapshot.receiptId, externalShopId: snapshot.externalShopId }, canDecide: Boolean(named && approval?.status === "pending" && revision.number === revision.refund.currentRevision && !revision.execution), canAuthorize: access.role === "owner" && approval?.status === "pending" && revision.number === revision.refund.currentRevision };
  }
  async function review(tx: Tx, actor: WorkspaceActor, wid: string, orderId: string, revisionId: string, at: Date) {
    const context = await reviewContext(tx, actor, wid, orderId, revisionId, at);
    return { access: context.access, order: context.order, revision: refundRevisionRecord(context.revision), currentRevision: context.revision.refund.currentRevision, balance: context.balance, canDecide: context.canDecide, canAuthorize: context.canAuthorize, canExecute: context.access.role === "owner" && context.approval?.status === "approved" && context.revision.number === context.revision.refund.currentRevision && !context.revision.execution, approvers: context.access.role === "owner" ? await approvers(tx, wid) : [] };
  }
  async function event(tx: Tx, actor: { id: string; name: string }, wid: string, orderId: string, type: string, requestKey: string, fingerprint: string, data: unknown, at: Date, refundId?: string) {
    return orderRefundEvent(tx, { workspaceId: wid, orderId, refundId, event: type, actorId: actor.id, actorName: actor.name, requestKey, fingerprint, data, at });
  }
  return {
    detail(actor: WorkspaceActor, wid: string, orderId: string) { return scoped(actor, wid, (tx, at) => detail(tx, actor, wid, uuid(orderId, "orderId"), at)); },
    review(actor: WorkspaceActor, wid: string, orderId: string, revisionId: string) { return scoped(actor, wid, (tx, at) => review(tx, actor, wid, uuid(orderId, "orderId"), revisionId, at)); },
    save(actor: WorkspaceActor, wid: string, orderId: string, value: unknown) {
      const input = fields(value, ["refundId", "expectedRevision", "caseId", "amountMinor", "currency", "lines", "reason", "requestKey"]), expected = integer(input.expectedRevision, "expectedRevision", true), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash(input), amountMinor = integer(input.amountMinor, "amountMinor"), currency = refundCurrency(input.currency), reason = text(input.reason, "reason"), refundId = input.refundId ? uuid(input.refundId, "refundId") : randomUUID();
      if (!Array.isArray(input.lines) || input.lines.length > 100) throw new OrderRefundError("lines", "Select the affected purchased lines and whole-number quantities, or leave an order-level refund unallocated.");
      const lineInputs = input.lines.map((value) => { const line = fields(value, ["lineId", "quantity"]); return { lineId: uuid(line.lineId, "lineId"), quantity: integer(line.quantity, "quantity") }; });
      if (new Set(lineInputs.map((line) => line.lineId)).size !== lineInputs.length) throw new OrderRefundError("lines", "Include each affected purchased line once.");
      return scoped(actor, wid, async (tx, at) => {
        const scope = await getOrderCancellationAccess(tx, actor, wid, orderId, at);
        if (await refundRetry(tx, wid, orderId, requestKey, "draft_saved", fingerprint)) return detail(tx, actor, wid, orderId, at);
        const state = await getOrderRefundSummary(tx, wid, orderId);
        if (state.balance.paidMinor === null || !state.balance.divisor || currency !== state.balance.currency) throw new OrderRefundError("currency", "Use the retained original payment currency and reconcile any missing payment first.", 409);
        if (amountMinor > state.balance.paidMinor) throw new OrderRefundError("amountMinor", "A refund proposal cannot exceed the original payment.");
        const previous = await tx.orderRefund.findFirst({ where: { id: refundId, workspaceId: wid, orderId }, include: refundInclude });
        if (input.refundId && !previous) throw new WorkspaceAccessError(404, "Refund proposal not found.");
        if ((previous?.currentRevision ?? 0) !== expected) throw new OrderRefundError("expectedRevision", "This refund proposal changed. Review the current saved revision.", 409);
        if (previous?.revisions.some((item) => item.execution && item.execution.status !== "not_completed")) throw new OrderRefundError("refundId", "This proposal already has a recorded external outcome. Resolve uncertainty or create a separate, legitimate partial-refund proposal.", 409);
        const caseId = input.caseId === undefined ? previous?.caseId ?? null : input.caseId ? uuid(input.caseId, "caseId") : null;
        if (previous && caseId !== previous.caseId) throw new OrderRefundError("caseId", "This refund retains its original linked case. Create a separate proposal for a different case.", 409);
        if (caseId) await getCustomerCaseInTransaction(tx, actor, wid, caseId, at);
        if (caseId && !await tx.customerCase.findFirst({ where: { id: caseId, workspaceId: wid, shopId: scope.order.shopId, orderId } })) throw new OrderRefundError("caseId", "Link only a case for this exact sale and shop.");
        const purchased = await tx.etsyOrderTransaction.findMany({ where: { workspaceId: wid, receiptId: state.receipt.id } });
        const lines = lineInputs.map((part) => { const line = purchased.find((row) => row.id === part.lineId); if (!line || part.quantity > purchasedQuantity(line)) throw new OrderRefundError("lines", "Select a line from this exact order and a quantity no greater than its original purchased quantity."); return { ...part, transactionId: line.transactionId, sku: line.sku, purchasedQuantity: purchasedQuantity(line) }; }).sort((a, b) => a.lineId.localeCompare(b.lineId));
        const number = (previous?.currentRevision ?? 0) + 1, snapshot: RefundSnapshot = { refundId, revision: number, orderId, shopId: scope.order.shopId, receiptId: state.receipt.receiptId, externalShopId: state.receipt.externalShopId, caseId, paidMinor: state.balance.paidMinor, amountMinor, currency, divisor: state.balance.divisor, lines, reason, approvalDoesNotMoveMoney: true };
        const last = previous?.revisions.find((row) => row.number === previous.currentRevision);
        if (last && hash({ ...(last.snapshot as object), revision: number }) === hash(snapshot)) return detail(tx, actor, wid, orderId, at);
        for (const old of previous?.revisions ?? []) if (old.approval?.status === "pending") {
          await tx.approvalRequest.update({ where: { id: old.approval.id }, data: { status: "superseded", updatedAt: at } });
          await tx.approvalEvent.create({ data: { approvalRequestId: old.approval.id, event: "superseded", actorId: actor.id, actorName: scope.actor.name, details: { subjectKind: REFUND_APPROVAL_SUBJECT, currentRevision: number }, createdAt: at } });
          await finishTask(tx, old.approval.taskId, scope.actor, "The exact refund amount or scope changed. Its earlier decision is history; review the new proposal. No money moved.", at);
        }
        if (previous) await tx.orderRefund.update({ where: { id: refundId }, data: { currentRevision: number } });
        else await tx.orderRefund.create({ data: { id: refundId, workspaceId: wid, shopId: scope.order.shopId, orderId, caseId, currentRevision: number, createdAt: at } });
        const revision = await tx.orderRefundRevision.create({ data: { workspaceId: wid, refundId, number, snapshot: refundJson(snapshot), snapshotHash: hash(snapshot), amountMinor, currency, divisor: snapshot.divisor, creatorId: actor.id, creatorName: scope.actor.name, requestKey, createdAt: at } });
        await event(tx, scope.actor, wid, orderId, "draft_saved", requestKey, fingerprint, { refundId, revisionId: revision.id, snapshotHash: revision.snapshotHash, amountMinor, currency, moneyMoved: false }, at, refundId);
        return detail(tx, actor, wid, orderId, at);
      });
    },
    requestReview(actor: WorkspaceActor, wid: string, orderId: string, refundId: string, value: unknown) {
      const input = fields(value, ["revision", "approverId", "dueDate", "changeSummary", "requestKey"]), expected = integer(input.revision, "revision"), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash({ refundId, ...input }), changeSummary = text(input.changeSummary, "changeSummary", 2000);
      let dueDate: Date; try { dueDate = new Date(validateTaskDate(input.dueDate) + "T00:00:00Z"); } catch { throw new OrderRefundError("dueDate", "Choose a valid review due date."); }
      return scoped(actor, wid, async (tx, at) => {
        const scope = await getOrderCancellationAccess(tx, actor, wid, orderId, at);
        if (await refundRetry(tx, wid, orderId, requestKey, "review_requested", fingerprint)) return detail(tx, actor, wid, orderId, at);
        const refund = await tx.orderRefund.findFirst({ where: { id: uuid(refundId, "refundId"), workspaceId: wid, orderId }, include: refundInclude }), revision = refund?.revisions.find((item) => item.number === refund.currentRevision);
        if (!refund || !revision || expected !== revision.number) throw new OrderRefundError("revision", "Request review of the current saved refund revision.", 409);
        if (revision.approval) { if (revision.approval.status === "pending") return detail(tx, actor, wid, orderId, at); throw new OrderRefundError("revision", "This exact refund proposal already has a decision. Save a changed proposal for fresh review.", 409); }
        if (revision.execution) throw new OrderRefundError("revision", "This proposal already has an external outcome.", 409);
        checkedBalance((await getOrderRefundSummary(tx, wid, orderId, revision.id)).balance, revision.amountMinor);
        const approverId = typeof input.approverId === "string" && input.approverId ? input.approverId : scope.owner.id;
        if (scope.access.role !== "owner" && approverId !== scope.owner.id) throw new WorkspaceAccessError(403, "Only the owner may authorise a named refund Reviewer.");
        const approver = (await approvers(tx, wid)).find((item) => item.id === approverId); if (!approver) throw new OrderRefundError("approverId", "Choose the owner or a current verified Reviewer.");
        const context = { orderId, refundId, revisionId: revision.id }, task = await tx.workspaceTask.create({ data: { workspaceId: wid, listingId: null, creatorId: actor.id, assigneeId: approver.id, kind: "approval", checklistSourceId: "PP005", title: "Review exact buyer refund proposal", expectedEvidence: "Use the private exact refund review. Ordinary task completion does not authorise or execute a refund.", evidenceRequired: true, dueDate, status: "open", nextAction: "The named authorised approver must inspect the exact amount, currency and affected quantities.", createdAt: at, updatedAt: at } });
        const approval = await tx.approvalRequest.create({ data: { workspaceId: wid, listingId: null, titleVersion: revision.number, subjectKind: REFUND_APPROVAL_SUBJECT, subjectSnapshot: refundJson({ ...(revision.snapshot as object), orderRefundContext: context, snapshotHash: revision.snapshotHash }), submittedTitle: "Buyer refund proposal", requesterId: actor.id, requesterName: scope.actor.name, approverId: approver.id, approverName: approver.name, authorizedById: approver.id === scope.owner.id ? null : scope.owner.id, authorizedAt: approver.id === scope.owner.id ? null : at, dueDate, changeSummary, taskId: task.id, createdAt: at, updatedAt: at } });
        await tx.orderRefundRevision.update({ where: { id: revision.id }, data: { approvalRequestId: approval.id } });
        await tx.approvalEvent.create({ data: { approvalRequestId: approval.id, event: "requested", actorId: actor.id, actorName: scope.actor.name, details: { subjectKind: REFUND_APPROVAL_SUBJECT, ...context, snapshotHash: revision.snapshotHash }, createdAt: at } });
        await tx.workspaceTaskEvent.create({ data: { taskId: task.id, event: "created", actorId: actor.id, actorName: scope.actor.name, details: { source: REFUND_APPROVAL_SUBJECT, orderRefundContext: context }, createdAt: at } });
        await tx.approvalNotification.create({ data: { approvalRequestId: approval.id, recipientId: scope.owner.id, event: "requested", message: "An exact buyer refund proposal needs its named decision. Approval reserves the amount and moves no money.", createdAt: at } });
        await event(tx, scope.actor, wid, orderId, "review_requested", requestKey, fingerprint, { ...context, approvalRequestId: approval.id, snapshotHash: revision.snapshotHash, reservedMinor: revision.amountMinor, moneyMoved: false }, at, refundId);
        return detail(tx, actor, wid, orderId, at);
      });
    },
    authorizeReview(actor: WorkspaceActor, wid: string, orderId: string, revisionId: string, value: unknown) {
      const input = fields(value, ["approverId", "requestKey"]), requestKey = uuid(input.requestKey, "requestKey"), approverId = text(input.approverId, "approverId", 200), fingerprint = hash({ revisionId, ...input });
      return scoped(actor, wid, async (tx, at) => {
        const context = await reviewContext(tx, actor, wid, orderId, revisionId, at); requireOwner(context.access);
        if (await refundRetry(tx, wid, orderId, requestKey, "approver_authorised", fingerprint)) return review(tx, actor, wid, orderId, revisionId, at);
        if (!context.canAuthorize || !context.approval) throw new OrderRefundError("review", "Only a current pending exact refund request can change its approver.", 409);
        const person = (await approvers(tx, wid)).find((item) => item.id === approverId); if (!person) throw new OrderRefundError("approverId", "Choose the owner or a current verified Reviewer.");
        await tx.approvalRequest.update({ where: { id: context.approval.id }, data: { approverId, approverName: person.name, authorizedById: approverId === context.owner.id ? null : context.owner.id, authorizedAt: approverId === context.owner.id ? null : at, updatedAt: at } });
        await tx.workspaceTask.update({ where: { id: context.approval.taskId }, data: { assigneeId: approverId, version: { increment: 1 }, updatedAt: at } });
        await tx.approvalEvent.create({ data: { approvalRequestId: context.approval.id, event: "approver_authorized", actorId: actor.id, actorName: context.actor.name, details: { revisionId, approverId }, createdAt: at } });
        await event(tx, context.actor, wid, orderId, "approver_authorised", requestKey, fingerprint, { revisionId, approverId }, at, context.revision.refundId);
        return review(tx, actor, wid, orderId, revisionId, at);
      });
    },
    decide(actor: WorkspaceActor, wid: string, orderId: string, revisionId: string, value: unknown) {
      const input = fields(value, ["snapshotHash", "decision", "reason", "requestKey"]), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash({ revisionId, ...input }), decision = String(input.decision), reason = typeof input.reason === "string" ? input.reason.trim() : "";
      if (!["approved", "changes_requested"].includes(decision) || decision === "changes_requested" && !reason || reason.length > 4000) throw new OrderRefundError("decision", "Approve this exact amount or request changes with a reason.");
      return scoped(actor, wid, async (tx, at) => {
        const context = await reviewContext(tx, actor, wid, orderId, revisionId, at), approval = context.approval;
        if (!approval || approval.approverId !== actor.id || context.access.role === "operator") throw new WorkspaceAccessError(403, "Only the named currently authorised owner or Reviewer may approve this exact refund.");
        if (await refundRetry(tx, wid, orderId, requestKey, "decided", fingerprint)) return review(tx, actor, wid, orderId, revisionId, at);
        if (approval.status !== "pending") { if (approval.status === decision && approval.decisionActorId === actor.id && approval.decisionReason === reason && input.snapshotHash === context.revision.snapshotHash) return review(tx, actor, wid, orderId, revisionId, at); throw new OrderRefundError("decision", "This exact refund already has a terminal decision.", 409); }
        if (!context.canDecide || input.snapshotHash !== context.revision.snapshotHash) throw new OrderRefundError("snapshotHash", "This refund review is stale. Inspect the current amount, currency and quantities.", 409);
        if (decision === "approved") checkedBalance((await getOrderRefundSummary(tx, wid, orderId, revisionId)).balance, context.revision.amountMinor);
        await tx.approvalRequest.update({ where: { id: approval.id }, data: { status: decision, decisionActorId: actor.id, decisionActorName: context.actor.name, decisionAt: at, decisionReason: reason, updatedAt: at } });
        await tx.approvalEvent.create({ data: { approvalRequestId: approval.id, event: decision, actorId: actor.id, actorName: context.actor.name, details: { subjectKind: REFUND_APPROVAL_SUBJECT, revisionId, snapshotHash: context.revision.snapshotHash, reason, moneyMoved: false }, createdAt: at } });
        await finishTask(tx, approval.taskId, context.actor, `Exact refund revision ${context.revision.number}: ${decision}. ${reason} No money moved.`, at);
        await tx.approvalNotification.create({ data: { approvalRequestId: approval.id, recipientId: context.owner.id, event: decision, message: "The exact buyer refund proposal was " + (decision === "approved" ? "approved. Its amount remains reserved until a separately evidenced external outcome." : "returned for changes. No money moved."), createdAt: at } });
        await event(tx, context.actor, wid, orderId, "decided", requestKey, fingerprint, { revisionId, decision, reason, snapshotHash: context.revision.snapshotHash, moneyMoved: false }, at, context.revision.refundId);
        return review(tx, actor, wid, orderId, revisionId, at);
      });
    },
    recordExternal(actor: WorkspaceActor, wid: string, orderId: string, revisionId: string, value: unknown) {
      const input = fields(value, ["snapshotHash", "channel", "externalReference", "outcome", "completedAt", "evidence", "confirmed", "requestKey"]), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash({ revisionId, ...input }), channel = String(input.channel), externalReference = text(input.externalReference, "externalReference", 240).normalize("NFC"), evidence = text(input.evidence, "evidence", 4000), outcome = String(input.outcome);
      if (input.confirmed !== true || !["etsy_manual", "other_manual"].includes(channel) || !["confirmed", "uncertain"].includes(outcome)) throw new OrderRefundError("confirmed", "Attest to the actual external outcome and its original channel reference. DoodleFleet does not issue this refund.");
      return scoped(actor, wid, async (tx, at) => {
        const context = await reviewContext(tx, actor, wid, orderId, revisionId, at); requireOwner(context.access);
        if (await refundRetry(tx, wid, orderId, requestKey, "external_recorded", fingerprint)) return detail(tx, actor, wid, orderId, at);
        if (context.revision.number !== context.revision.refund.currentRevision || context.approval?.status !== "approved" || input.snapshotHash !== context.revision.snapshotHash) throw new OrderRefundError("snapshotHash", "Record the external outcome only for the current exact approved refund amount.", 409);
        const referenceKey = hash({ channel, externalReference }), existing = await tx.orderRefundExecution.findUnique({ where: { workspaceId_shopId_channel_referenceKey: { workspaceId: wid, shopId: context.revision.refund.shopId, channel, referenceKey } } });
        if (existing) { if (existing.revisionId === revisionId && existing.status === outcome) return detail(tx, actor, wid, orderId, at); throw new OrderRefundError("externalReference", "This exact channel reference already has a retained outcome. Resolve that record; never record it as a second refund.", 409); }
        if (context.revision.execution) throw new OrderRefundError("revisionId", "This proposal already has a recorded external outcome. Resolve its uncertainty instead of recording another payment.", 409);
        const completedAt = outcome === "confirmed" ? refundTime(input.completedAt, "completedAt") : null;
        if (completedAt && completedAt > at) throw new OrderRefundError("completedAt", "Record an actual past completion time.");
        if (outcome === "uncertain" && input.completedAt) throw new OrderRefundError("completedAt", "An uncertain refund cannot have a confirmed completion time.");
        const state = await getOrderRefundSummary(tx, wid, orderId, revisionId);
        if (completedAt && completedAt < state.receipt.purchaseAt) throw new OrderRefundError("completedAt", "A refund completion must follow the original purchase.");
        // This records a real external fact; it never sends money. Existing unknown
        // receipt amounts cannot be inferred to match, so they remain held afterward.
        if (state.balance.paidMinor === null || context.revision.amountMinor + state.balance.refundedMinor + state.balance.reservedMinor > state.balance.paidMinor) throw new OrderRefundError("amountMinor", "Other recorded or reserved refunds already consume this payment. Reconcile their outcomes before recording another execution.", 409);
        const execution = await tx.orderRefundExecution.create({ data: { workspaceId: wid, shopId: context.revision.refund.shopId, orderId, revisionId, channel, externalReference, referenceKey, status: outcome, amountMinor: context.revision.amountMinor, currency: context.revision.currency, divisor: context.revision.divisor, completedAt, recordedById: actor.id, recordedByName: context.actor.name, recordedAt: at, requestKey, externalEvidence: refundJson({ note: evidence, manualAttestation: true, moneyMovedByPeppyPress: false }) } });
        await event(tx, context.actor, wid, orderId, "external_recorded", requestKey, fingerprint, { executionId: execution.id, revisionId, outcome, channel, externalReference, amountMinor: execution.amountMinor, currency: execution.currency, completedAt: completedAt?.toISOString() ?? null, evidence, moneyMovedByPeppyPress: false }, at, context.revision.refundId);
        return detail(tx, actor, wid, orderId, at);
      });
    },
    recordExternalFact(actor: WorkspaceActor, wid: string, orderId: string, value: unknown) {
      const input = fields(value, ["amountMinor", "currency", "lines", "reason", "channel", "externalReference", "outcome", "completedAt", "evidence", "confirmed", "requestKey"]), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash(input), amountMinor = integer(input.amountMinor, "amountMinor"), currency = refundCurrency(input.currency), reason = text(input.reason, "reason"), channel = String(input.channel), externalReference = text(input.externalReference, "externalReference", 240).normalize("NFC"), outcome = String(input.outcome), evidence = text(input.evidence, "evidence", 4000);
      if (input.confirmed !== true || !["etsy_manual", "other_manual"].includes(channel) || !["confirmed", "uncertain"].includes(outcome)) throw new OrderRefundError("confirmed", "Record only a real prior external refund or uncertain original reference. This is not permission to issue a new refund.");
      if (!Array.isArray(input.lines) || input.lines.length > 100) throw new OrderRefundError("lines", "Record the affected purchased lines, or leave an order-level external refund unallocated.");
      const parts = input.lines.map((value) => { const part = fields(value, ["lineId", "quantity"]); return { lineId: uuid(part.lineId, "lineId"), quantity: integer(part.quantity, "quantity") }; });
      if (new Set(parts.map((part) => part.lineId)).size !== parts.length) throw new OrderRefundError("lines", "Include each affected line once.");
      return scoped(actor, wid, async (tx, at) => {
        const scope = await getOrderCancellationAccess(tx, actor, wid, orderId, at); requireOwner(scope.access);
        if (await refundRetry(tx, wid, orderId, requestKey, "external_fact_recorded", fingerprint)) return detail(tx, actor, wid, orderId, at);
        const referenceKey = hash({ channel, externalReference }), previous = await tx.orderRefundExecution.findUnique({ where: { workspaceId_shopId_channel_referenceKey: { workspaceId: wid, shopId: scope.order.shopId, channel, referenceKey } } });
        if (previous) { if (previous.orderId === orderId && previous.amountMinor === amountMinor && previous.currency === currency && previous.status === outcome) return detail(tx, actor, wid, orderId, at); throw new OrderRefundError("externalReference", "This original external reference already has a different retained outcome. Resolve its record; do not add another refund.", 409); }
        const state = await getOrderRefundSummary(tx, wid, orderId), balance = state.balance;
        if (balance.paidMinor === null || !balance.divisor || currency !== balance.currency || balance.refundedMinor + balance.reservedMinor + amountMinor > balance.paidMinor) throw new OrderRefundError("amountMinor", "This external record exceeds the original payment or conflicts with other recorded/reserved refunds. Reconcile their outcomes first.", 409);
        const completedAt = outcome === "confirmed" ? refundTime(input.completedAt, "completedAt") : null;
        if (completedAt && (completedAt > at || completedAt < state.receipt.purchaseAt)) throw new OrderRefundError("completedAt", "Record an actual external completion after the purchase and no later than now.");
        if (outcome === "uncertain" && input.completedAt) throw new OrderRefundError("completedAt", "An uncertain original reference has no confirmed completion time.");
        const purchased = await tx.etsyOrderTransaction.findMany({ where: { workspaceId: wid, receiptId: state.receipt.id } }), lines = parts.map((part) => { const line = purchased.find((item) => item.id === part.lineId); if (!line || part.quantity > purchasedQuantity(line)) throw new OrderRefundError("lines", "Record only an original purchased line and quantity from this exact sale."); return { ...part, transactionId: line.transactionId, sku: line.sku, purchasedQuantity: purchasedQuantity(line) }; }).sort((a, b) => a.lineId.localeCompare(b.lineId));
        const refundId = randomUUID(), snapshot: RefundSnapshot = { refundId, revision: 1, orderId, shopId: scope.order.shopId, receiptId: state.receipt.receiptId, externalShopId: state.receipt.externalShopId, caseId: null, paidMinor: balance.paidMinor, amountMinor, currency, divisor: balance.divisor, lines, reason, approvalDoesNotMoveMoney: true, externalRecordOnly: true };
        await tx.orderRefund.create({ data: { id: refundId, workspaceId: wid, shopId: scope.order.shopId, orderId, currentRevision: 1, createdAt: at } });
        const revision = await tx.orderRefundRevision.create({ data: { workspaceId: wid, refundId, number: 1, snapshot: refundJson(snapshot), snapshotHash: hash(snapshot), amountMinor, currency, divisor: balance.divisor, creatorId: actor.id, creatorName: scope.actor.name, requestKey, createdAt: at } });
        const execution = await tx.orderRefundExecution.create({ data: { workspaceId: wid, shopId: scope.order.shopId, orderId, revisionId: revision.id, channel, externalReference, referenceKey, status: outcome, amountMinor, currency, divisor: balance.divisor, completedAt, recordedById: actor.id, recordedByName: scope.actor.name, recordedAt: at, requestKey, externalEvidence: refundJson({ note: evidence, manualAttestation: true, externalRecordOnly: true, retrospectiveApproval: false, moneyMovedByPeppyPress: false }) } });
        await event(tx, scope.actor, wid, orderId, "external_fact_recorded", requestKey, fingerprint, { revisionId: revision.id, executionId: execution.id, amountMinor, currency, channel, externalReference, outcome, completedAt: completedAt?.toISOString() ?? null, evidence, retrospectiveApproval: false, moneyMovedByPeppyPress: false }, at, refundId);
        return detail(tx, actor, wid, orderId, at);
      });
    },
    resolveExternal(actor: WorkspaceActor, wid: string, orderId: string, executionId: string, value: unknown) {
      const input = fields(value, ["outcome", "completedAt", "evidence", "confirmed", "requestKey"]), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash({ executionId, ...input }), outcome = String(input.outcome), evidence = text(input.evidence, "evidence", 4000);
      if (input.confirmed !== true || !["confirmed", "not_completed"].includes(outcome)) throw new OrderRefundError("confirmed", "Explicitly verify whether the original uncertain refund completed. Do not attempt another refund while the outcome is unknown.");
      return scoped(actor, wid, async (tx, at) => {
        const scope = await getOrderCancellationAccess(tx, actor, wid, orderId, at); requireOwner(scope.access);
        if (await refundRetry(tx, wid, orderId, requestKey, "external_resolved", fingerprint)) return detail(tx, actor, wid, orderId, at);
        const execution = await tx.orderRefundExecution.findFirst({ where: { id: uuid(executionId, "executionId"), workspaceId: wid, orderId }, include: { revision: true } });
        if (!execution) throw new WorkspaceAccessError(404, "External refund record not found.");
        if (execution.status !== "uncertain") { if (execution.status === outcome) return detail(tx, actor, wid, orderId, at); throw new OrderRefundError("outcome", "This external refund already has a resolved outcome. Its history cannot be reversed.", 409); }
        const completedAt = outcome === "confirmed" ? refundTime(input.completedAt, "completedAt") : null;
        if (completedAt && completedAt > at) throw new OrderRefundError("completedAt", "Record an actual past completion time.");
        if (completedAt && completedAt < scope.receipt.purchaseAt) throw new OrderRefundError("completedAt", "A refund completion must follow the original purchase.");
        await tx.orderRefundExecution.update({ where: { id: execution.id }, data: { status: outcome, completedAt, externalEvidence: refundJson({ note: evidence, originalEvidence: execution.externalEvidence, resolvedById: actor.id, resolvedByName: scope.actor.name, resolvedAt: at.toISOString(), manualAttestation: true, moneyMovedByPeppyPress: false }) } });
        await event(tx, scope.actor, wid, orderId, "external_resolved", requestKey, fingerprint, { executionId, originalReference: execution.externalReference, outcome, evidence, completedAt: completedAt?.toISOString() ?? null, moneyMovedByPeppyPress: false }, at, execution.revision.refundId);
        return detail(tx, actor, wid, orderId, at);
      });
    },
    reconcileObservation(actor: WorkspaceActor, wid: string, orderId: string, value: unknown) {
      const input = fields(value, ["observationId", "allocations", "reason", "confirmed", "requestKey"]), requestKey = uuid(input.requestKey, "requestKey"), observationId = uuid(input.observationId, "observationId"), fingerprint = hash(input), reason = text(input.reason, "reason", 4000);
      if (input.confirmed !== true || !Array.isArray(input.allocations) || input.allocations.length > 200) throw new OrderRefundError("confirmed", "Explicitly attest which documented external references are included in this exact Etsy receipt snapshot.");
      const allocations = input.allocations.map((value) => { const part = fields(value, ["executionId", "amountMinor"]); return { executionId: uuid(part.executionId, "executionId"), amountMinor: integer(part.amountMinor, "amountMinor") }; }).sort((a, b) => a.executionId.localeCompare(b.executionId));
      if (new Set(allocations.map((part) => part.executionId)).size !== allocations.length) throw new OrderRefundError("allocations", "Match each external reference at most once in this snapshot.");
      return scoped(actor, wid, async (tx, at) => {
        const scope = await getOrderCancellationAccess(tx, actor, wid, orderId, at); requireOwner(scope.access);
        if (await refundRetry(tx, wid, orderId, requestKey, "receipt_reconciled", fingerprint)) return detail(tx, actor, wid, orderId, at);
        const observation = await tx.orderRefundObservation.findFirst({ where: { id: observationId, workspaceId: wid, orderId } });
        if (!observation || observation.issue || observation.totalMinor === null) throw new OrderRefundError("observationId", "Reconcile a valid retained receipt refund snapshot for this exact order.", 409);
        const state = await getOrderRefundSummary(tx, wid, orderId), maximum = Math.max(0, ...state.observations.map((item) => item.totalMinor ?? 0));
        if (observation.totalMinor !== maximum || observation.currency !== state.balance.currency || observation.divisor !== state.balance.divisor) throw new OrderRefundError("observationId", "Review the current highest external refund evidence and its original currency.", 409);
        let total = 0;
        for (const part of allocations) { const execution = state.executions.find((item) => item.id === part.executionId); if (!execution || execution.status !== "confirmed" || execution.currency !== observation.currency || execution.divisor !== observation.divisor || part.amountMinor > execution.amountMinor) throw new OrderRefundError("allocations", "Match only a confirmed external reference from this exact order, within its documented amount and currency."); total += part.amountMinor; }
        if (total > observation.totalMinor) throw new OrderRefundError("allocations", "The selected references exceed the external refund snapshot total.");
        await tx.orderRefundReconciliation.create({ data: { workspaceId: wid, orderId, observationId, allocations: refundJson(allocations), reason, actorId: actor.id, actorName: scope.actor.name, requestKey, createdAt: at } });
        await event(tx, scope.actor, wid, orderId, "receipt_reconciled", requestKey, fingerprint, { observationId, sourceFingerprint: observation.sourceFingerprint, allocations, reason, inferredIdentity: false }, at);
        return detail(tx, actor, wid, orderId, at);
      });
    },
  };
}
export type OrderRefundService = ReturnType<typeof createOrderRefundService>;
export type OrderRefundDetail = Awaited<ReturnType<OrderRefundService["detail"]>>;
export type OrderRefundReview = Awaited<ReturnType<OrderRefundService["review"]>>;
