import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

// Old-schema migration fixtures deliberately exercise earlier boundaries. The
// production migration supplies these columns before the new code is deployed.
export async function productLifecycleInTransaction(tx: Prisma.TransactionClient, workspaceId: string, productId: string) {
  const columns = await tx.$queryRaw<{ present: boolean }[]>`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='status') AS present`;
  if (!columns[0]?.present) return { status: "active", retiredAt: null as Date | null };
  const rows = await tx.$queryRaw<{ status: string; retiredAt: Date | null }[]>`SELECT status, retired_at AS "retiredAt" FROM products WHERE id=${productId}::uuid AND workspace_id=${workspaceId}`;
  if (!rows.length) throw new WorkspaceAccessError(404, "Product not found in this workspace.");
  return rows[0];
}

export async function assertProductActiveForNewWork(tx: Prisma.TransactionClient, workspaceId: string, productId: string) {
  const current = await productLifecycleInTransaction(tx, workspaceId, productId);
  if (current.status === "archived" || current.retiredAt) throw new WorkspaceAccessError(409, "This product is retired. Its SKU, existing orders and catalogue history remain available, but it cannot be used for a new draft or production configuration.");
}

export async function productLifecyclesInTransaction(tx: Prisma.TransactionClient, workspaceId: string, productIds: string[]) {
  const result = new Map(productIds.map((id) => [id, { status: "active", retiredAt: null as Date | null }]));
  if (!productIds.length) return result;
  const columns = await tx.$queryRaw<{ present: boolean }[]>`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='status') AS present`;
  if (!columns[0]?.present) return result;
  const rows = await tx.$queryRaw<{ id: string; status: string; retiredAt: Date | null }[]>(Prisma.sql`SELECT id,status,retired_at AS "retiredAt" FROM products WHERE workspace_id=${workspaceId} AND id IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))})`);
  for (const row of rows) result.set(row.id, { status: row.status, retiredAt: row.retiredAt });
  return result;
}

export async function assertListingProductActiveForNewWork(tx: Prisma.TransactionClient, workspaceId: string, listingId: string) {
  const columns = await tx.$queryRaw<{ present: boolean }[]>`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='status') AS present`;
  if (!columns[0]?.present) return;
  const editor = await tx.listingEditorState.findFirst({ where: { listingId, workspaceId }, select: { productId: true } });
  if (editor) {
    if (editor.productId) await assertProductActiveForNewWork(tx, workspaceId, editor.productId);
    return;
  }
  const linked = await tx.productListingLink.findMany({ where: { listingId, workspaceId }, select: { productId: true } });
  const ids = new Set(linked.map((link) => link.productId));
  for (const id of ids) await assertProductActiveForNewWork(tx, workspaceId, id);
}

/** New-work pickers follow the write guard without hiding saved records or
 * requiring PP024 editor tables in earlier migration fixtures. */
export async function retiredProductListingIdsInTransaction(tx: Prisma.TransactionClient, workspaceId: string, listingIds: string[]) {
  const retired = new Set<string>();
  if (!listingIds.length) return retired;
  const columns = await tx.$queryRaw<{ present: boolean }[]>`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='status') AS present`;
  if (!columns[0]?.present) return retired;
  const editors = await tx.listingEditorState.findMany({ where: { workspaceId, listingId: { in: listingIds } }, select: { listingId: true, productId: true } });
  const links = await tx.productListingLink.findMany({ where: { workspaceId, listingId: { in: listingIds } }, select: { listingId: true, productId: true } });
  const currentProductListings = new Set(editors.map((row) => row.listingId));
  const references = [...editors.flatMap((row) => row.productId ? [{ listingId: row.listingId, productId: row.productId }] : []), ...links.filter((row) => !currentProductListings.has(row.listingId))];
  const states = await productLifecyclesInTransaction(tx, workspaceId, [...new Set(references.map((row) => row.productId))]);
  for (const row of references) {
    const state = states.get(row.productId);
    if (state?.status === "archived" || state?.retiredAt) retired.add(row.listingId);
  }
  return retired;
}
