import "server-only";

import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import type { PrismaClient } from "@/generated/prisma/client";
import { createPrintShrimpCrypto, type PrintShrimpCrypto } from "@/lib/supplier-connections/crypto";
import { readPrintShrimpConfiguration } from "@/lib/supplier-connections/config";
import { assertPrintShrimpApiKey } from "@/lib/supplier-connections/provider";
import { getSupplierOrderAccessInTransaction } from "@/lib/supplier-orders/access";
import { lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import type { PrintShrimpOrderProvider, PrintShrimpOrderSession } from "./provider";

/** Raw credentials exist only inside this server callback. Its request hook
 * rechecks the shop grant and pinned account generation immediately before each
 * documented supplier operation; reconciliation does not acquire a create grant. */
export function createSupplierOrderCredentialSession(configuration: { database: PrismaClient; provider: PrintShrimpOrderProvider; crypto?: PrintShrimpCrypto; now?: () => Date }) {
  const { database, provider } = configuration, crypto = configuration.crypto ?? createPrintShrimpCrypto(readPrintShrimpConfiguration().encryptionKey);
  function now() { const value = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(value.getTime())) throw new WorkspaceAccessError(400, "Use a valid supplier-session time."); return value; }
  return {
    async withSession<T>(actor: WorkspaceActor, workspaceId: string, shopId: string, expected: { connectionId: string; generation: number }, work: (session: PrintShrimpOrderSession) => Promise<T>, guard?: () => Promise<void>): Promise<T> {
      async function credential() {
        return database.$transaction(async (tx) => {
          await lockWorkspace(tx, workspaceId);
          await assertHandoverConnectionOpen(tx, workspaceId, expected.connectionId);
          await getSupplierOrderAccessInTransaction(tx, actor, workspaceId, shopId, now());
          const assigned = await tx.supplierShopFulfilment.findFirst({ where: { workspaceId, shopId, connectionId: expected.connectionId } });
          const account = assigned ? await tx.supplierAccountConnection.findFirst({ where: { id: expected.connectionId, workspaceId, provider: "printshrimp", generation: expected.generation } }) : null;
          if (!account || account.status === "disconnected" || !account.encryptedCredential) throw new WorkspaceAccessError(409, "The original supplier connection is unavailable or has changed. Reconcile its recorded external reference before proceeding.");
          let key: string;
          try { key = crypto.decrypt(account.encryptedCredential, JSON.stringify([workspaceId, account.id, account.generation])); assertPrintShrimpApiKey(key); }
          catch { throw new WorkspaceAccessError(409, "The pinned supplier credential cannot be read securely. Ask the owner to check the connection; no replacement order was sent."); }
          return key;
        });
      }
      const key = await credential();
      const session = provider.session(key, { beforeRequest: async () => {
        const current = await credential();
        if (current !== key) throw new WorkspaceAccessError(409, "The supplier credential changed during this request. Reconcile the original reference before proceeding.");
        await guard?.();
      } });
      return work(session);
    },
  };
}
export type SupplierOrderCredentialSession = ReturnType<typeof createSupplierOrderCredentialSession>;
