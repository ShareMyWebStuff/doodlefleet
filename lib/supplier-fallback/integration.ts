import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { supplierHash } from "@/lib/suppliers/policy";

/** A selected fallback never silently becomes another primary-supplier order. */
export async function fallbackLineExclusionsInTransaction(tx: Prisma.TransactionClient, workspaceId: string, orderId: string) {
  const present = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.supplier_fallback_routes') IS NOT NULL AS present`;
  const routes = present[0]?.present ? await tx.$queryRaw<{ id: string; lineId: string; fingerprint: string }[]>`
    SELECT DISTINCT ON (line_id) id, line_id AS "lineId", fingerprint
    FROM supplier_fallback_routes
    WHERE workspace_id = ${workspaceId} AND order_id = ${orderId}
    ORDER BY line_id, number DESC, id DESC
  ` : [];
  return { lineIds: new Set(routes.map(route => route.lineId)), routes, fingerprint: supplierHash(routes) };
}
