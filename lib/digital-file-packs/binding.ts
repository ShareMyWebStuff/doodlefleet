import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { resolveDigitalPackAtPurchase } from "./data";
import type { DigitalPackManifest } from "./policy";

export async function digitalOrderFilesAvailable(tx: Prisma.TransactionClient) {
  const tables = await tx.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.digital_order_file_bindings') IS NOT NULL AS available`;
  return tables[0]?.available === true;
}

/** Called inside the same locked transaction as the paid receipt and its lines.
 * A missing purchase-time version is also an immutable result: a replay must
 * never replace it with whichever file happens to be current after purchase. */
export async function bindDigitalOrderLineInTransaction(
  tx: Prisma.TransactionClient,
  input: { workspaceId: string; orderId: string; shopId: string; lineId: string; listingId: string | null; purchaseAt: Date; isDigital: boolean },
  at: Date,
) {
  if (!input.isDigital || !await digitalOrderFilesAvailable(tx)) return null;
  const prior = await tx.digitalOrderFileBinding.findUnique({ where: { lineId_workspaceId: { lineId: input.lineId, workspaceId: input.workspaceId } } });
  if (prior) return prior;
  const released = input.listingId ? await resolveDigitalPackAtPurchase(tx, { workspaceId: input.workspaceId, listingId: input.listingId, shopId: input.shopId, channel: "etsy", purchaseAt: input.purchaseAt }) : null;
  const missing: DigitalPackManifest = { schemaVersion: 1, listingId: input.listingId ?? "", shopId: input.shopId, channel: "etsy", files: [] };
  return tx.digitalOrderFileBinding.create({ data: {
    workspaceId: input.workspaceId, orderId: input.orderId, shopId: input.shopId, lineId: input.lineId, listingId: input.listingId,
    channel: "etsy", purchaseAt: input.purchaseAt, packId: released?.packId ?? null, revisionId: released?.id ?? null,
    resolution: released ? "resolved" : input.listingId ? "no_pack" : "unmatched",
    manifest: JSON.parse(JSON.stringify(released?.manifest ?? missing)) as Prisma.InputJsonValue, resolvedAt: at,
  } });
}

export async function digitalOrderFileBindingInTransaction(tx: Prisma.TransactionClient, workspaceId: string, lineId: string) {
  if (!await digitalOrderFilesAvailable(tx)) return { available: false, binding: null };
  return { available: true, binding: await tx.digitalOrderFileBinding.findFirst({ where: { workspaceId, lineId } }) };
}
