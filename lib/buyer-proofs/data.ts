import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess } from "@/lib/workspaces/access";
import { orderDetail } from "@/lib/etsy-receipts/data";
import { effectivePersonalisationForPurchaseInTransaction } from "@/lib/personalisation/service";
import { validatePersonalisationWording } from "@/lib/personalisation/renderer";
import { readinessHash } from "@/lib/order-readiness/policy";
import { normalizePrintRenderSettings, printInches } from "@/lib/prints/geometry";
import { samePhysicalSize, sizeInMillimetres } from "@/lib/suppliers/policy";
import { BuyerProofError, buyerProofHash, type BuyerProofDetail, type BuyerProofSnapshot, type BuyerProofVersionRecord } from "./policy";

export const proofVersionInclude = { productionRender: true, previewRender: true, decision: true, links: { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }] }, reminder: true } satisfies Prisma.BuyerProofVersionInclude;
export async function proofOwner(tx: Prisma.TransactionClient, workspaceId: string) {
  const workspace = await tx.workspace.findUnique({ where: { id: workspaceId }, include: { owner: true } });
  if (!workspace || workspace.owner.role !== "seller" || !workspace.owner.emailVerified || workspace.owner.banned) throw new WorkspaceAccessError(403, "The workspace owner is no longer authorised to share this private proof.");
  return { owner: workspace.owner, access: await getWorkspaceAccess(tx, workspace.owner, workspaceId) };
}

/** Same exact source fingerprint as PP032; no present-day template substitutes for purchase terms. */
export async function currentProofSourceInTransaction(tx: Prisma.TransactionClient, workspaceId: string, lineId: string) {
  const { owner, access } = await proofOwner(tx, workspaceId);
  const purchased = await tx.etsyOrderTransaction.findFirst({ where: { id: lineId, workspaceId }, include: { receipt: true } });
  if (!purchased) throw new WorkspaceAccessError(404, "Order line not found in this workspace.");
  const original = await orderDetail(tx, access, purchased.receipt.orderId), line = original.lines.find((item) => item.id === lineId)!;
  if (!original.receipt || original.order.status === "cancelled") throw new BuyerProofError("order", "This receipt is cancelled; its buyer proof cannot be shared, approved or released.", 409);
  if (!original.receipt.isPaid || ["unpaid", "refunded", "partially_refunded"].includes(original.order.status)) throw new BuyerProofError("payment", "Review the original paid receipt and adjustments before preparing a buyer proof.", 409);
  if (line.mappingStatus !== "matched" || !line.listingId || !line.variantId || line.quantity < 1) throw new BuyerProofError("line", "Match this exact purchased transaction and variant before generating a production file.", 409);
  const policyVersion = await effectivePersonalisationForPurchaseInTransaction(tx, access, line.listingId, line.purchaseAt);
  if (!policyVersion) throw new BuyerProofError("policy", "No approved personalisation design and proof policy was effective at purchase.", 409);
  const latest = await tx.orderBuyerEvidence.findFirst({ where: { workspaceId, orderId: original.order.id }, orderBy: { sequence: "desc" } });
  const buyer = latest?.payload as { personalisation?: Record<string, string>; address?: unknown; ambiguousPersonalisation?: string[] } | undefined;
  const text = buyer?.personalisation?.[line.transactionId] ?? "";
  if (buyer?.ambiguousPersonalisation?.includes(line.transactionId)) throw new BuyerProofError("wording", "Confirm which buyer wording belongs to this purchased personalisation field.", 409);
  const checked = await validatePersonalisationWording(policyVersion.snapshot, text);
  if (!checked.valid) throw new BuyerProofError("wording", checked.issues.join(" "), 409);
  const variant = await tx.productVariant.findFirst({ where: { id: line.variantId, workspaceId }, include: { product: true } });
  if (!variant || variant.product.sourceArtworkId !== policyVersion.snapshot.print.artworkId) throw new BuyerProofError("artwork", "The purchase-time design does not match this variant's retained source artwork.", 409);
  const base = await tx.printApproval.findFirst({ where: { id: policyVersion.snapshot.print.approvalId, workspaceId }, include: { render: true } });
  if (!base || base.render.status !== "completed" || base.outputChecksum !== policyVersion.snapshot.print.checksum || base.render.outputSha256 !== base.outputChecksum || base.render.inputVersionId !== policyVersion.snapshot.print.versionId || !base.render.outputWidth || !base.render.outputHeight || !base.render.outputContentType) throw new BuyerProofError("print", "The exact approved print used by this purchase-time design is unavailable or inconsistent.", 409);
  if (!line.isDigital) {
    const captured = line.mappingSnapshot?.variant;
    const capturedSize = captured && typeof captured === "object" && !Array.isArray(captured) && "size" in captured && typeof captured.size === "string" ? captured.size : null;
    if (!capturedSize) throw new BuyerProofError("print", `The purchased variant's physical size was not retained${variant.size ? `; the current catalogue says ${variant.size}` : ""}. Review the original purchased size before preparing its production file.`, 409);
    const purchasedSize = sizeInMillimetres(capturedSize);
    if (!purchasedSize) throw new BuyerProofError("print", `The purchased size ${capturedSize} has no supported physical dimensions. Confirm its exact dimensions before preparing a production file.`, 409);
    let physical: { widthMm: number; heightMm: number };
    try {
      const saved = normalizePrintRenderSettings(base.render.settings);
      if (saved.kind !== "print-full") throw new Error("Not a full print");
      physical = { widthMm: printInches(saved.print.size.width, saved.print.size.unit) * 25.4, heightMm: printInches(saved.print.size.height, saved.print.size.unit) * 25.4 };
    } catch { throw new BuyerProofError("print", "The purchase-time design has no valid saved physical print specification. Review the exact approved print; pixel dimensions alone do not establish its paper size.", 409); }
    if (!samePhysicalSize(purchasedSize, physical)) throw new BuyerProofError("print", `The purchased ${capturedSize} variant does not match the approved personalisation print's ${physical.widthMm.toFixed(2)} x ${physical.heightMm.toFixed(2)} mm paper size. Use a purchase-time design for the exact purchased size.`, 409);
  }
  const inputFingerprint = readinessHash({ lineId, variantId: line.variantId, quantity: line.quantity, policyVersionId: policyVersion.id, text, address: line.isDigital ? null : buyer?.address ?? null });
  const snapshot: BuyerProofSnapshot = { policy: policyVersion.snapshot, text, transactionId: line.transactionId, variantId: line.variantId, quantity: line.quantity, basePrint: { approvalId: base.id, renderId: base.render.id, outputKey: base.render.outputKey, checksum: base.outputChecksum, width: base.render.outputWidth, height: base.render.outputHeight, contentType: base.render.outputContentType, inputVersionId: base.render.inputVersionId } };
  return { owner, access, line, receipt: original.receipt, order: original.order, policyVersion, inputFingerprint, text, snapshot };
}

function renderRecord(row: { id: string; status: string; lastError: string | null; outputSha256: string | null; outputWidth: number | null; outputHeight: number | null }) { return { id: row.id, status: row.status, error: row.lastError, checksum: row.outputSha256, width: row.outputWidth, height: row.outputHeight }; }
export async function proofLineDetail(tx: Prisma.TransactionClient, access: WorkspaceAccess, lineId: string, at = new Date()): Promise<BuyerProofDetail> {
  const line = await tx.etsyOrderTransaction.findFirst({ where: { id: lineId, workspaceId: access.id }, include: { receipt: { include: { order: { include: { shop: true } } } } } });
  if (!line) throw new WorkspaceAccessError(404, "Order line not found in this workspace.");
  const state = await tx.buyerProofState.findUnique({ where: { lineId }, include: { events: { orderBy: { sequence: "asc" } }, versions: { include: proofVersionInclude, orderBy: { number: "desc" } } } });
  let source: Awaited<ReturnType<typeof currentProofSourceInTransaction>> | null = null, blocker: string | null = null;
  try { source = await currentProofSourceInTransaction(tx, access.id, lineId); } catch (error) { if (error instanceof WorkspaceAccessError) blocker = error.message; else throw error; }
  const current = state?.versions.find((version) => version.id === state.currentVersionId), policy = source?.snapshot.policy.policy ?? (current?.snapshot as BuyerProofSnapshot | undefined)?.policy.policy;
  const cancelled = line.receipt.order.status === "cancelled", stale = Boolean(current && (!source || current.inputFingerprint !== source.inputFingerprint));
  const versions: BuyerProofVersionRecord[] = (state?.versions ?? []).map((version) => {
    if (buyerProofHash(version.snapshot) !== version.snapshotHash) throw new BuyerProofError("version", "The retained production design failed its integrity check.", 503);
    const active = version.id === state?.currentVersionId && !state?.correctionRequired && !cancelled && !stale;
    const failed = version.productionRender.status === "failed" || version.previewRender.status === "failed", complete = version.productionRender.status === "completed" && version.previewRender.status === "completed";
    const status = !active ? "superseded" : version.decision?.decision ?? (failed ? "render_failed" : !complete ? "rendering" : version.links.some((link) => !link.revokedAt && link.sentAt !== null && link.expiresAt > at) ? "awaiting_buyer" : "awaiting_share");
    return { id: version.id, number: version.number, inputFingerprint: version.inputFingerprint, wording: (version.snapshot as BuyerProofSnapshot).text, policyVersionId: version.policyVersionId, createdAt: version.createdAt, requesterName: version.requesterName, revisionReason: version.revisionReason, current: active, status, nextAction: status === "approved" ? "Approved file retained for fulfilment" : status === "changes_requested" ? "Correct the wording and generate a new proof" : status === "render_failed" ? "Retry the failed render" : status === "rendering" ? "Wait for the render worker" : status === "awaiting_buyer" ? "Await the buyer's explicit decision" : status === "awaiting_share" ? "Inspect and share this proof" : "Retained history; open the current version", production: renderRecord(version.productionRender), preview: renderRecord(version.previewRender), decision: version.decision ? { id: version.decision.id, decision: version.decision.decision, comment: version.decision.comment, actor: version.decision.actor, createdAt: version.decision.createdAt, productionReference: version.decision.productionReference, contentHash: version.decision.contentHash } : null, links: version.links.map(({ id, sentAt, expiresAt, revokedAt, channel, reference, senderName }) => ({ id, sentAt, expiresAt, revokedAt, channel, reference, senderName })), reminder: version.reminder ? { id: version.reminder.id, dueAt: version.reminder.dueAt, status: version.reminder.status, sentAt: version.reminder.sentAt, lastError: version.reminder.lastError } : null };
  });
  const active = versions.find((version) => version.id === current?.id), allowance = policy?.revisionAllowance ?? 0, used = state?.revisionCount ?? 0;
  if (!blocker && current && used >= allowance) blocker = "The revision allowance agreed at purchase is exhausted. Agree additional work before generating another correction.";
  const status = cancelled ? "cancelled" : state?.correctionRequired ? "correction_required" : stale ? "input_changed" : active?.status ?? "not_started";
  const latest = await tx.orderBuyerEvidence.findFirst({ where: { workspaceId: access.id, orderId: line.receipt.orderId }, orderBy: { sequence: "desc" } });
  const currentWording = source?.text ?? ((latest?.payload as { personalisation?: Record<string, string> } | undefined)?.personalisation?.[line.transactionId] ?? "");
  return { access, orderId: line.receipt.orderId, lineId, transactionId: line.transactionId, receiptId: line.receipt.receiptId, shopName: line.receipt.order.shop.name, sku: line.sku, quantity: line.quantity, cancelled, currentVersion: current?.number ?? null, currentVersionId: current?.id ?? null, status, nextAction: cancelled ? "Keep this cancelled line blocked" : state?.correctionRequired || stale ? "Correct the order's buyer wording and generate a fresh proof" : active?.nextAction ?? blocker ?? "Generate the first production file and buyer preview", correctionRequired: state?.correctionRequired ?? false, revisionCount: used, revisionAllowance: allowance, reminderHours: policy?.reminderHours ?? 0, currentWording, eligibleToGenerate: blocker === null, generationBlocker: blocker, versions, history: (state?.events ?? []).map((event) => ({ id: event.id, event: event.event, actorName: event.actorName, createdAt: event.createdAt, data: event.data as Record<string, unknown> })) };
}
