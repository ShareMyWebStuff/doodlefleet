import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

/** An isolated restored database retains historical queue/credential rows for
 * verification, but must never use them to contact Etsy or PrintShrimp. */
export async function assertNotRestoreTarget(tx: Pick<Prisma.TransactionClient, "$queryRaw">) {
  const table = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.restore_isolation') IS NOT NULL AS present`;
  if (!table[0]?.present) return;
  const marker = await tx.$queryRaw<{ present: boolean }[]>`SELECT EXISTS(SELECT 1 FROM restore_isolation WHERE id=1) present`;
  if (marker[0]?.present) throw new WorkspaceAccessError(409, "This database is an isolated restore rehearsal. Connections, external jobs and provider operations are disabled.");
}
