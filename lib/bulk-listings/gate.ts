import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { launchDetail } from "@/lib/launch-checklists/data";
import { WorkspaceAccessError, type WorkspaceAccess } from "@/lib/workspaces/access";
import { syncDecisions, syncHash } from "@/lib/etsy-sync/policy";
import { findBulk } from "./data";
import { BulkListingError, type BulkItemSnapshot } from "./policy";

/** Trusted server dependency for isolated provider fixtures. Production always
 * uses the current PP030/045 evidence, never a request flag or environment bypass. */
export type BulkLaunchCheck = (tx: Prisma.TransactionClient, access: WorkspaceAccess, shopId: string) => Promise<void>;

export const assertBulkLaunch: BulkLaunchCheck = async (tx, access, shopId) => {
  const latest = await tx.launchPilot.findFirst({ where: { workspaceId: access.id, shopId }, select: { id: true }, orderBy: { number: "desc" } });
  if (!latest) throw new WorkspaceAccessError(409, "Complete and sign off this shop's launch checklist before applying a bulk Etsy update.");
  const detail = await launchDetail(tx, access, latest.id);
  if (!detail.readiness.canExpand) throw new WorkspaceAccessError(409, detail.readiness.blockers[0]?.message ?? "The shop's current launch evidence needs owner sign-off before a bulk Etsy update.");
};

/** The immutable item ID is also the PP029 request key. The worker can enforce
 * batch authority even if it claims the child job before the web request has
 * attached that child's ID to the parent item. */
export async function assertBulkSyncWrite(
  tx: Prisma.TransactionClient,
  access: WorkspaceAccess,
  job: { workspaceId: string; listingId: string; shopId: string; requestKey: string; reviewId: string; fingerprint: string; decisionHash: string; requesterId: string },
  launchCheck: BulkLaunchCheck = assertBulkLaunch,
) {
  const present = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.bulk_listing_items') IS NOT NULL AS present`;
  if (!present[0]?.present) return; // Earlier PP029 migration fixtures have no bulk work.
  const item = await tx.bulkListingItem.findUnique({ where: { id: job.requestKey }, include: { batch: { include: { decision: true } } } });
  if (!item) return;
  const batch = await findBulk(tx, access, item.batchId), decision = batch.decision, snapshot = item.snapshot as unknown as BulkItemSnapshot, remote = snapshot.remote;
  if (item.workspaceId !== access.id || job.workspaceId !== access.id || item.listingId !== job.listingId || batch.mode !== "etsy" || batch.workspaceId !== access.id || !decision || decision.actorId !== access.ownerId || decision.fingerprint !== batch.fingerprint || job.requesterId !== access.ownerId || item.status === "excluded" || item.status === "requires_review" || snapshot.exclusions.length || !remote || remote.shopId !== job.shopId || remote.reviewId !== job.reviewId || remote.fingerprint !== job.fingerprint || syncHash(syncDecisions(remote.decisions).sort((a, b) => a.fieldKey.localeCompare(b.fieldKey))) !== job.decisionHash) {
    throw new BulkListingError("approval", "This Etsy operation does not match the exact owner-approved bulk preview. Open a new preview before writing.", 409);
  }
  const listing = await tx.listing.findFirst({ where: { id: item.listingId, workspaceId: access.id }, select: { titleVersion: true, updatedAt: true, editorState: { select: { version: true } } } });
  if (!listing || listing.titleVersion !== snapshot.titleVersion || (listing.editorState?.version ?? 0) !== snapshot.editorVersion || listing.updatedAt.toISOString() !== snapshot.listingUpdatedAt) {
    throw new BulkListingError("revision", "The listing changed after this bulk preview. Preserve the newer edit and review a fresh batch.", 409);
  }
  await launchCheck(tx, access, job.shopId);
}
