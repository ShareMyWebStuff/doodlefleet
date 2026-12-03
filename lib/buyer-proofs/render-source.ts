import "server-only";

import type { ArtworkRender, Prisma } from "@/generated/prisma/client";
import { getWorkspaceAccess } from "@/lib/workspaces/access";
import { currentProofSourceInTransaction } from "@/lib/buyer-proofs/data";
import { buyerProofHash, type BuyerProofSnapshot } from "@/lib/buyer-proofs/policy";
import { BUYER_PROOF_PREVIEW_KIND, normalizeBuyerProofRenderSettings } from "@/lib/buyer-proofs/render-settings";

export class BuyerProofRenderError extends Error {
  constructor(message = "The current buyer proof and its purchased source could not be verified. Open the private Proof queue before retrying.") { super(message); this.name = "BuyerProofRenderError"; }
}

/** Executed under the same workspace lock as claim/commit. No private source
 * bytes are exposed to ordinary artwork jobs, and a stale worker cannot turn
 * a cancelled or reopened line into an approved production record. */
export async function buyerProofRenderSourceInTransaction(tx: Prisma.TransactionClient, row: Pick<ArtworkRender, "id" | "workspaceId" | "inputVersionId" | "settings">) {
  const settings = normalizeBuyerProofRenderSettings(row.settings);
  const version = await tx.buyerProofVersion.findFirst({ where: { id: settings.proofId, workspaceId: row.workspaceId, lineId: settings.lineId } });
  if (!version || (settings.kind === BUYER_PROOF_PREVIEW_KIND ? version.previewRenderId : version.productionRenderId) !== row.id) throw new BuyerProofRenderError();
  const state = await tx.buyerProofState.findFirst({ where: { id: version.stateId, workspaceId: row.workspaceId, lineId: version.lineId, orderId: version.orderId } });
  if (!state || state.currentVersionId !== version.id || state.correctionRequired) throw new BuyerProofRenderError("This buyer proof has been superseded or reopened. Its queued file cannot replace the current correction.");
  const requester = await tx.user.findUnique({ where: { id: version.requesterId }, select: { id: true, role: true, emailVerified: true, banned: true } });
  if (!requester) throw new BuyerProofRenderError();
  const access = await getWorkspaceAccess(tx, requester, row.workspaceId);
  if (access.role !== "owner" || access.ownerId !== requester.id) throw new BuyerProofRenderError("The owner who queued this private proof no longer has the required authority.");
  let current;
  try { current = await currentProofSourceInTransaction(tx, row.workspaceId, version.lineId); }
  catch { throw new BuyerProofRenderError("The order is cancelled, its buyer inputs changed or the purchase-time design is no longer eligible. Inspect the current line before rendering."); }
  if (current.inputFingerprint !== version.inputFingerprint || current.policyVersion.id !== version.policyVersionId) throw new BuyerProofRenderError("The buyer wording or purchase-time policy changed. Generate a new proof version for the current line.");
  const snapshot = version.snapshot as unknown as BuyerProofSnapshot;
  if (buyerProofHash(snapshot) !== version.snapshotHash || buyerProofHash(snapshot.policy) !== buyerProofHash(current.policyVersion.snapshot) || snapshot.basePrint.inputVersionId !== row.inputVersionId || snapshot.policy.print.versionId !== row.inputVersionId || snapshot.basePrint.approvalId !== snapshot.policy.print.approvalId || snapshot.basePrint.checksum !== snapshot.policy.print.checksum || snapshot.text !== current.text) throw new BuyerProofRenderError("The pinned proof snapshot failed its integrity check. Retained versions have not been replaced.");
  const approval = await tx.printApproval.findFirst({ where: { id: snapshot.basePrint.approvalId, workspaceId: row.workspaceId }, include: { render: true, revision: { select: { inputVersionId: true } } } });
  const base = approval?.render;
  if (!approval || !base || base.id !== snapshot.basePrint.renderId || base.status !== "completed" || base.inputVersionId !== row.inputVersionId || approval.revision.inputVersionId !== row.inputVersionId || base.outputKey !== snapshot.basePrint.outputKey || base.outputSha256 !== snapshot.basePrint.checksum || approval.outputChecksum !== base.outputSha256 || !base.outputByteSize || base.outputWidth !== snapshot.basePrint.width || base.outputHeight !== snapshot.basePrint.height || base.outputContentType !== snapshot.basePrint.contentType) throw new BuyerProofRenderError("The exact purchased approved print is unavailable or differs from this proof version.");
  const production = await tx.artworkRender.findFirst({ where: { id: version.productionRenderId, workspaceId: row.workspaceId, inputVersionId: row.inputVersionId } });
  if (!production || settings.kind === BUYER_PROOF_PREVIEW_KIND && settings.productionRenderId !== production.id) throw new BuyerProofRenderError();
  return { version, snapshot, base, production, settings };
}
