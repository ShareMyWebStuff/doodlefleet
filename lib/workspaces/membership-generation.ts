import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";

/** PP003 acceptance evidence is append-only. Hashing the complete ordered ID
 * set distinguishes revoke/rejoin even when membership/audit clocks coincide;
 * random UUID ordering must never be interpreted as event chronology. */
export async function workspaceMembershipAuditGeneration(tx: Prisma.TransactionClient, workspaceId: string, userId: string) {
  const rows = await tx.workspaceAccessAudit.findMany({ where: { workspaceId, targetUserId: userId, event: "accepted" }, select: { id: true }, orderBy: { id: "asc" } });
  return rows.length ? createHash("sha256").update(JSON.stringify(rows.map((row) => row.id))).digest("hex") : null;
}
