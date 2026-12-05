import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { assertWorkspacePermission, getWorkspaceAccess, lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { requireStorefrontAccess, requireStorefrontOwner, type StorefrontAccess } from "./access";
import { agreedStorefrontRevision, assertStorefrontPurchaseAuthority, replayStorefrontEvent, storefrontFields, storefrontHash, storefrontInstant, storefrontJson, storefrontMutationSource, storefrontText, storefrontUuid } from "./data";
import { createStorefrontCrypto, type StorefrontCrypto } from "./crypto";
import { assertStorefrontProviderProof, createShopifyStorefrontProvider, storefrontShopDomain, StorefrontProviderError, type StorefrontProvider } from "./provider";
import { checkStorefrontOrder, ingestStorefrontOrder } from "./orders";

export type StorefrontVerificationServiceInput = { database: PrismaClient; now?: () => Date; crypto?: StorefrontCrypto; providerFactory?: (input: { shopDomain: string; accessToken: string }) => StorefrontProvider };
type Result = { id: string; status: string; verificationId?: string; orderId?: string; failureCode?: string; failureKind?: "permission" | "transient" | "invalid_response" | "incomplete" | "configuration" };
export function createStorefrontVerificationService(configuration: StorefrontVerificationServiceInput) {
  const database = configuration.database, crypto = configuration.crypto ?? createStorefrontCrypto(process.env.SHOPIFY_TOKEN_ENCRYPTION_KEY ?? ""), providerFactory = configuration.providerFactory ?? createShopifyStorefrontProvider;
  const now = () => new Date(configuration.now?.() ?? new Date());
  const scopeRun = <T>(actor: WorkspaceActor, workspaceId: string, shopId: string, work: (tx: Prisma.TransactionClient, scope: StorefrontAccess, at: Date) => Promise<T>) => database.$transaction(async tx => { await lockWorkspace(tx, workspaceId); const access = await getWorkspaceAccess(tx, actor, workspaceId); assertWorkspacePermission(access, "storefront-pilot:read"); await assertHandoverConnectionOpen(tx, workspaceId); const scope = await requireStorefrontAccess(tx, actor, access, shopId); if (!scope.pilot) throw new WorkspaceAccessError(409, "Assign and prepare this shop's storefront pilot first."); const at = now(); await storefrontMutationSource(tx, scope, at); return work(tx, scope, at); }, { timeout: 30000 });
  const context = (workspaceId: string, pilotId: string, credentialId: string, domain: string) => `storefront:${workspaceId}:${pilotId}:${credentialId}:${domain}`;
  async function event(tx: Prisma.TransactionClient, scope: StorefrontAccess, action: string, key: string, value: unknown, subjectId: string, at: Date, outcome: "confirmed" | "failed" = "confirmed") {
    await tx.storefrontEvent.create({ data: { workspaceId: scope.access.id, pilotId: scope.pilot!.id, action, requestKey: key, fingerprint: storefrontHash(value), subjectId, actorId: scope.actor.id, actorName: scope.actor.name, outcome, details: {}, createdAt: at } });
    await appendGovernanceAudit(tx, { workspaceId: scope.access.id, actor: scope.actor, action: `storefront_${action}`, subjectType: "storefront_pilot", subjectId: scope.pilot!.id, version: subjectId, outcome, requestKey: key, at });
  }
  async function bounded<T>(read: (signal: AbortSignal) => Promise<T>) { const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined; try { return await Promise.race([read(controller.signal), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { controller.abort(); reject(new StorefrontProviderError("transient", "read_timeout")); }, 20000); })]); } finally { if (timer) clearTimeout(timer); } }
  async function credential(tx: Prisma.TransactionClient, scope: StorefrontAccess) { const row = await tx.storefrontCredential.findUnique({ where: { pilotId: scope.pilot!.id } }); if (!row || row.revokedAt || !row.tokenCiphertext) throw new WorkspaceAccessError(409, "The merchant must connect this exact Shopify store's read credential first."); return row; }
  function providerFor(row: Awaited<ReturnType<typeof credential>>) { return providerFactory({ shopDomain: row.domain, accessToken: crypto.decrypt(row.tokenCiphertext!, context(row.workspaceId, row.pilotId, row.id, row.domain)) }); }
  async function failed(tx: Prisma.TransactionClient, scope: StorefrontAccess, kind: "shop" | "order", reference: string, key: string, action: string, input: unknown, at: Date, error: unknown, credentialId?: string): Promise<Result> {
    at = now(); await storefrontMutationSource(tx, scope, at);
    const known = error instanceof StorefrontProviderError ? error : new StorefrontProviderError("transient", "read_failed"), row = await tx.storefrontVerification.create({ data: { workspaceId: scope.access.id, pilotId: scope.pilot!.id, revisionId: scope.pilot!.agreedRevisionId, kind, status: "failed", origin: "unknown", providerKey: "shopify_admin_graphql", reference, proof: { failureCode: known.code, failureKind: known.kind }, actorId: scope.actor.id, actorName: scope.actor.name, createdAt: at } });
    if (credentialId) await tx.storefrontCredential.update({ where: { id: credentialId }, data: { lastCheckedAt: at, failureCode: known.code, nextAction: known.message, updatedAt: at } });
    await event(tx, scope, action, key, input, row.id, at, "failed"); return { id: row.id, status: "failed", failureCode: known.code, failureKind: known.kind };
  }
  async function previous(tx: Prisma.TransactionClient, scope: StorefrontAccess, action: string, key: string, input: unknown): Promise<Result | null> { const saved = await replayStorefrontEvent(tx, scope, action, key, input); if (!saved) return null; const verification = await tx.storefrontVerification.findUnique({ where: { id: saved.subjectId }, include: { order: { select: { id: true } } } }); return verification ? { id: verification.id, status: verification.status, orderId: verification.order?.id, ...(verification.status === "failed" ? verification.proof as { failureCode?: string; failureKind?: Result["failureKind"] } : {}) } : { id: saved.subjectId, status: "recorded" }; }
  function finish(result: Result) { if (result.status === "failed") throw new StorefrontProviderError(result.failureKind ?? "transient", result.failureCode ?? "read_failed"); return result; }
  return {
    async connect(actor: WorkspaceActor, workspaceId: string, shopId: string, value: unknown) {
      const input = storefrontFields(value, ["domain", "accessToken", "reference", "confirmed", "requestKey"]), domain = storefrontShopDomain(input.domain), key = storefrontUuid(input.requestKey), reference = storefrontText(input.reference, "Merchant read-access evidence", 200), token = storefrontText(input.accessToken, "Read access token", 4096);
      if (input.confirmed !== true) throw new WorkspaceAccessError(400, "The merchant must explicitly confirm permission for this exact store's read-only verification.");
      const safeInput = { domain, reference, confirmed: true };
      return finish(await scopeRun(actor, workspaceId, shopId, async (tx, scope, at) => {
        requireStorefrontOwner(scope); const retry = await previous(tx, scope, "connected", key, safeInput); if (retry) return retry;
        const current = await tx.storefrontCredential.findUnique({ where: { pilotId: scope.pilot!.id } }); if (current && current.domain !== domain) throw new WorkspaceAccessError(409, "Use a separate saved shop for another Shopify store. A credential change cannot retarget this shop's retained orders.");
        const provider = providerFactory({ shopDomain: domain, accessToken: token }); let proof;
        try { proof = await bounded(signal => provider.verifyStore({ signal })); assertStorefrontProviderProof(provider, proof); } catch (error) { return failed(tx, scope, "shop", reference, key, "connected", safeInput, at, error); }
        at = now(); await storefrontMutationSource(tx, scope, at);
        if (current?.shopifyShopId && current.shopifyShopId !== proof.shopId) throw new WorkspaceAccessError(409, "This token identifies another Shopify shop. The previous verified store and records remain intact.");
        const id = current?.id ?? randomUUID(), cipher = crypto.encrypt(token, context(workspaceId, scope.pilot!.id, id, domain));
        const data = { domain, tokenCiphertext: cipher, shopifyShopId: proof.shopId, proof: storefrontJson(proof), revokedAt: null, lastCheckedAt: at, lastSuccessfulAt: at, failureCode: null, nextAction: null, updatedAt: at };
        if (current) await tx.storefrontCredential.update({ where: { id }, data: { ...data, generation: { increment: 1 } } }); else await tx.storefrontCredential.create({ data: { ...data, id, workspaceId, pilotId: scope.pilot!.id, creatorId: scope.actor.id, creatorName: scope.actor.name, createdAt: at } });
        const verification = await tx.storefrontVerification.create({ data: { workspaceId, pilotId: scope.pilot!.id, revisionId: scope.pilot!.agreedRevisionId, kind: "shop", status: "verified", origin: proof.origin, providerKey: provider.key, reference, proof: storefrontJson(proof), actorId: scope.actor.id, actorName: scope.actor.name, createdAt: at } });
        await event(tx, scope, "connected", key, safeInput, verification.id, at); return { id, verificationId: verification.id, status: "verified" };
      }));
    },
    disconnect(actor: WorkspaceActor, workspaceId: string, shopId: string, value: unknown) {
      const input = storefrontFields(value, ["reason", "requestKey"]), key = storefrontUuid(input.requestKey), reason = storefrontText(input.reason, "Disconnect reason", 2000);
      return scopeRun(actor, workspaceId, shopId, async (tx, scope, at) => { requireStorefrontOwner(scope); const retry = await previous(tx, scope, "disconnected", key, { reason }); if (retry) return retry; const row = await tx.storefrontCredential.findUnique({ where: { pilotId: scope.pilot!.id } }); if (!row) throw new WorkspaceAccessError(404, "Storefront credential not found."); if (!row.revokedAt) await tx.storefrontCredential.update({ where: { id: row.id }, data: { tokenCiphertext: null, revokedAt: at, generation: { increment: 1 }, updatedAt: at } }); await event(tx, scope, "disconnected", key, { reason }, row.id, at); return { id: row.id, status: "revoked" }; });
    },
    async verifyShop(actor: WorkspaceActor, workspaceId: string, shopId: string, value: unknown) {
      const input = storefrontFields(value, ["requestKey"]), key = storefrontUuid(input.requestKey);
      return finish(await scopeRun(actor, workspaceId, shopId, async (tx, scope, at) => { const retry = await previous(tx, scope, "shop_checked", key, {}); if (retry) return retry; const row = await credential(tx, scope), provider = providerFor(row); let proof;
        try { proof = await bounded(signal => provider.verifyStore({ signal })); assertStorefrontProviderProof(provider, proof); if (proof.shopId !== row.shopifyShopId) throw new StorefrontProviderError("invalid_response", "shop_mismatch"); } catch (error) { return failed(tx, scope, "shop", row.domain, key, "shop_checked", {}, at, error, row.id); }
        at = now(); await storefrontMutationSource(tx, scope, at);
        await tx.storefrontCredential.update({ where: { id: row.id }, data: { proof: storefrontJson(proof), lastCheckedAt: at, lastSuccessfulAt: at, failureCode: null, nextAction: null, updatedAt: at } });
        const verification = await tx.storefrontVerification.create({ data: { workspaceId, pilotId: scope.pilot!.id, revisionId: scope.pilot!.agreedRevisionId, kind: "shop", status: "verified", origin: proof.origin, providerKey: provider.key, reference: row.domain, proof: storefrontJson(proof), actorId: scope.actor.id, actorName: scope.actor.name, createdAt: at } }); await event(tx, scope, "shop_checked", key, {}, verification.id, at); return { id: verification.id, status: "verified" };
      }));
    },
    async importOrder(actor: WorkspaceActor, workspaceId: string, shopId: string, value: unknown) {
      const input = storefrontFields(value, ["orderId", "requestKey"]), key = storefrontUuid(input.requestKey), orderId = storefrontText(input.orderId, "Shopify order ID", 200);
      return finish(await scopeRun(actor, workspaceId, shopId, async (tx, scope, at) => {
        const safeInput = { orderId }, retry = await previous(tx, scope, "order_checked", key, safeInput); if (retry) return retry;
        const revision = await agreedStorefrontRevision(tx, scope), row = await credential(tx, scope), provider = providerFor(row); let receipt;
        try { receipt = await bounded(signal => provider.readOrder({ orderId, signal })); if (receipt) { assertStorefrontProviderProof(provider, receipt); if (receipt.shop.shopId !== row.shopifyShopId || receipt.shop.myshopifyDomain !== row.domain) throw new StorefrontProviderError("invalid_response", "shop_mismatch"); } } catch (error) { return failed(tx, scope, "order", orderId, key, "order_checked", safeInput, at, error, row.id); }
        at = now(); await storefrontMutationSource(tx, scope, at);
        const status = !receipt ? "missing" : !receipt.paid ? "not_paid" : "verified";
        const existing = receipt ? await tx.storefrontVerifiedOrder.findUnique({ where: { pilotId_externalOrderId: { pilotId: scope.pilot!.id, externalOrderId: receipt.externalOrderId } } }) : null, evidenceRevision = existing ? await tx.storefrontScopeRevision.findUniqueOrThrow({ where: { id: existing.revisionId } }) : revision;
        const verification = await tx.storefrontVerification.create({ data: { workspaceId, pilotId: scope.pilot!.id, revisionId: evidenceRevision.id, kind: "order", status, origin: receipt?.origin ?? "unknown", providerKey: provider.key, reference: orderId, proof: storefrontJson(receipt ?? { orderId, found: false }), actorId: scope.actor.id, actorName: scope.actor.name, createdAt: at } });
        if (!receipt || !receipt.paid) {
          let nativeId: string | undefined;
          if (receipt && existing) { await tx.$executeRaw`SELECT set_config('peppypress.storefront_verification',${verification.id},true)`; nativeId = (await ingestStorefrontOrder(tx, scope, evidenceRevision, row.id, verification.id, receipt, existing.authorisationId, at)).id; }
          await tx.storefrontCredential.update({ where: { id: row.id }, data: { lastCheckedAt: at, lastSuccessfulAt: at, failureCode: null, nextAction: null, updatedAt: at } }); await event(tx, scope, "order_checked", key, safeInput, verification.id, at); return { id: verification.id, status, ...(nativeId ? { orderId: nativeId } : {}) };
        }
        if (!existing) checkStorefrontOrder(scope, revision, receipt, at);
        const authorisationId = existing ? existing.authorisationId : await assertStorefrontPurchaseAuthority(tx, scope, revision, receipt, at);
        await tx.$executeRaw`SELECT set_config('peppypress.storefront_verification',${verification.id},true)`;
        const order = await ingestStorefrontOrder(tx, scope, evidenceRevision, row.id, verification.id, receipt, authorisationId, at);
        await tx.storefrontCredential.update({ where: { id: row.id }, data: { lastCheckedAt: at, lastSuccessfulAt: at, failureCode: null, nextAction: null, updatedAt: at } });
        await event(tx, scope, "order_checked", key, safeInput, verification.id, at); return { id: verification.id, status, orderId: order.id };
      }));
    },
    recordConfirmation(actor: WorkspaceActor, workspaceId: string, shopId: string, storefrontOrderId: string, value: unknown) {
      const input = storefrontFields(value, ["reference", "confirmedAt", "evidence", "requestKey"]), key = storefrontUuid(input.requestKey), id = storefrontUuid(storefrontOrderId, "Storefront order"), reference = storefrontText(input.reference, "Order confirmation reference", 200), evidence = storefrontText(input.evidence, "External email evidence", 4000), confirmedAt = storefrontInstant(input.confirmedAt, "Confirmation time");
      return scopeRun(actor, workspaceId, shopId, async (tx, scope, at) => {
        const safeInput = { id, reference, confirmedAt, evidence }, retry = await previous(tx, scope, "confirmation_recorded", key, safeInput); if (retry) return retry;
        const order = await tx.storefrontVerifiedOrder.findFirst({ where: { id, workspaceId, pilotId: scope.pilot!.id }, include: { lines: true } }); if (!order) throw new WorkspaceAccessError(404, "Storefront order not found in this shop.");
        if (confirmedAt > at || confirmedAt < order.purchaseAt) throw new WorkspaceAccessError(400, "Record a confirmation time after purchase and no later than now.");
        const row = await credential(tx, scope), provider = providerFor(row), capture = provider.readConfirmation ? await bounded(signal => provider.readConfirmation!({ orderId: order.externalOrderId, reference, signal })) : null;
        at = now(); await storefrontMutationSource(tx, scope, at);
        if (provider.readConfirmation && !capture) throw new WorkspaceAccessError(409, "The local notification adapter cannot find that exact order-confirmation reference.");
        if (capture) { assertStorefrontProviderProof(provider, capture); if (order.origin !== "fixture" || capture.externalOrderId !== order.externalOrderId || order.lines.length !== 1 || capture.sku !== order.lines[0].sku || capture.quantity !== order.lines[0].quantity || capture.totalMinor !== order.totalMinor || capture.currency !== order.currency || Date.parse(capture.sentAt) < order.purchaseAt.getTime() || Date.parse(capture.sentAt) > at.getTime()) throw new WorkspaceAccessError(409, "The captured confirmation does not match this exact purchased SKU, quantity, total or time."); }
        const previousRow = await tx.storefrontConfirmation.findUnique({ where: { storefrontOrderId_reference: { storefrontOrderId: id, reference } } }), origin = capture ? "local_capture" : "operator_reported", source = capture ? storefrontJson(capture) : { reference, operatorReported: true };
        if (previousRow && (previousRow.evidence !== evidence || previousRow.origin !== origin || previousRow.messageHash !== (capture?.messageHash ?? null))) throw new WorkspaceAccessError(409, "This original confirmation reference already has different evidence. Retain it and record a separate follow-up reference.");
        const saved = previousRow ?? await tx.storefrontConfirmation.create({ data: { workspaceId, storefrontOrderId: id, reference, status: "recorded", origin, actorId: scope.actor.id, actorName: scope.actor.name, confirmedAt: capture ? new Date(capture.sentAt) : confirmedAt, evidence, messageHash: capture?.messageHash, source, createdAt: at } });
        await event(tx, scope, "confirmation_recorded", key, safeInput, saved.id, at); return { id: saved.id, status: "recorded" };
      });
    }
  };
}
