import "server-only";
import { inheritPilotProviderSession } from "@/lib/pilot-runs/origin";

import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { EtsyOAuthAttempt, Prisma, PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertEtsyIdentityAllowed, assertEtsyInitiatorAllowed, etsyConsentScopes, etsyListingConsentScopes, etsyReceiptConsentScopes, etsyDispatchConsentScopes, etsyShipmentEndpointApproval, etsyShipmentConfigurationIssue, ETSY_PUBLISH_SCOPES, ETSY_RECEIPT_SCOPES, ETSY_SHIPMENT_SCOPES, ETSY_SUPPORTED_SCOPES, EtsyConfigurationError, etsyDeploymentSummary, type EtsyConfiguration, type EtsyListingConsentPurpose } from "@/lib/etsy/config";
import { EtsyCredentialError, type createEtsyCrypto } from "@/lib/etsy/crypto";
import { EtsyProviderError, type EtsyIdentity, type EtsyProvider, type EtsyTokens } from "@/lib/etsy/provider";
import { createEtsyImportProvider, type EtsyImportProvider, type EtsyImportReadResult } from "@/lib/etsy/import-provider";
import { createEtsyPublishProvider, EtsyPublishError, type EtsyPublishContext, type EtsyPublishProvider, type EtsyPublishSession } from "@/lib/etsy/publish-provider";
import { createEtsySyncProvider, type EtsySyncProvider, type EtsySyncSession } from "@/lib/etsy/sync-provider";
import { createEtsyReceiptProvider, type EtsyReceiptContext, type EtsyReceiptProvider, type EtsyReceiptSession } from "@/lib/etsy/receipt-provider";
import { createEtsyOrderDetailsProvider, type EtsyOrderDetailsProvider, type EtsyOrderDetailsSession } from "@/lib/etsy/order-details-provider";
import { createEtsyShipmentProvider, type EtsyShipmentProvider, type EtsyShipmentSession, type EtsyShipmentReadSession } from "@/lib/etsy/shipment-provider";

type Crypto = ReturnType<typeof createEtsyCrypto>;
type StoredTokens = { accessToken: string; refreshToken: string; expiresAt: string; scopes: string[]; userId: string };
type FailureCode = "consent_denied" | "expired" | "superseded" | "shop_mismatch" | "app_not_permitted" | "credential_unusable" | "provider_unavailable" | "provider_forbidden" | "invalid_callback";
type CallbackResult = { workspaceId: string; shopId: string; attemptId: string; outcome: "confirmation_required" | "failed"; messageCode: FailureCode | "confirm_shop" };
const activeAttemptStatuses = ["pending", "processing", "candidate", "confirming"];
const attemptLifetime = 10 * 60_000;
const operationLifetime = 120_000;
const identitySelect = { id: true, name: true, etsyOnboarding: true } as const;
function hash(value: string) { return createHash("sha256").update(value).digest("hex"); }
function context(kind: string, workspaceId: string, shopId: string, attemptId?: string) { return JSON.stringify(["etsy", kind, workspaceId, shopId, ...(attemptId ? [attemptId] : [])]); }
function fields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((key) => !allowed.includes(key))) throw new WorkspaceAccessError(400, "Provide only the supported Etsy connection fields.");
  return input as Record<string, unknown>;
}
function sessionHash(value: string) { if (typeof value !== "string" || !value || value.length > 500) throw new WorkspaceAccessError(403, "The initiating sign-in session is required."); return hash(value); }
function attemptId(value: unknown) { if (typeof value !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value)) throw new WorkspaceAccessError(400, "Choose a current Etsy consent attempt."); return value; }
function failure(error: unknown): FailureCode {
  if (error instanceof EtsyShopMismatchError) return "shop_mismatch";
  if (error instanceof EtsyConfigurationError) return "app_not_permitted";
  if (error instanceof EtsyCredentialError) return "credential_unusable";
  if (error instanceof EtsyProviderError && ["unauthorized", "revoked"].includes(error.kind)) return "credential_unusable";
  if (error instanceof EtsyProviderError && error.kind === "forbidden") return "provider_forbidden";
  return "provider_unavailable";
}
class EtsyShopMismatchError extends Error { constructor() { super("The authorised Etsy shop differs from the shop previously verified for this local shop."); } }
async function shop(tx: Prisma.TransactionClient, workspaceId: string, shopId: string) {
  if (typeof shopId !== "string" || !shopId || shopId.length > 200) throw new WorkspaceAccessError(404, "Shop not found.");
  const row = await tx.shop.findFirst({ where: { id: shopId, workspaceId }, select: identitySelect });
  if (!row) throw new WorkspaceAccessError(404, "Shop not found."); return row;
}
function callbackResult(attempt: EtsyOAuthAttempt, messageCode: FailureCode | "confirm_shop"): CallbackResult { return { workspaceId: attempt.workspaceId, shopId: attempt.shopId, attemptId: attempt.id, outcome: messageCode === "confirm_shop" ? "confirmation_required" : "failed", messageCode }; }

export function createEtsyConnectionService(config: { database: PrismaClient; provider: EtsyProvider; crypto: Crypto; configuration: EtsyConfiguration; now?: () => Date; listingReader?: EtsyImportProvider; publishingProvider?: EtsyPublishProvider; syncProvider?: EtsySyncProvider; receiptProvider?: EtsyReceiptProvider; orderDetailsProvider?: EtsyOrderDetailsProvider; shipmentProvider?: EtsyShipmentProvider }) {
  const { database, provider, crypto, configuration } = config;
  const listingReader = config.listingReader ?? createEtsyImportProvider(configuration);
  const publishingProvider = config.publishingProvider ?? createEtsyPublishProvider(configuration);
  const syncProvider = config.syncProvider ?? createEtsySyncProvider(configuration);
  const receiptProvider = config.receiptProvider ?? createEtsyReceiptProvider(configuration);
  const orderDetailsProvider = config.orderDetailsProvider ?? createEtsyOrderDetailsProvider(configuration);
  const shipmentProvider = config.shipmentProvider ?? createEtsyShipmentProvider(configuration);
  const clock = config.now ?? (() => new Date());
  const appFingerprint = hash(configuration.clientId);
  function now() { const value = new Date(clock().getTime()); if (!Number.isFinite(value.getTime())) throw new WorkspaceAccessError(400, "A valid server time is required."); return value; }
  function initiate(actor: WorkspaceActor) { try { assertEtsyInitiatorAllowed(configuration, actor.id); } catch { throw new WorkspaceAccessError(403, "This deployment or account is not permitted to start Etsy consent. Check the recorded app approval and permitted own-shop accounts."); } }
  function identityAllowed(userId: string) { assertEtsyIdentityAllowed(configuration, userId); }
  function storeTokens(tokens: EtsyTokens): StoredTokens { return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, userId: tokens.userId, scopes: [...tokens.scopes], expiresAt: new Date(now().getTime() + tokens.expiresIn * 1000).toISOString() }; }
  function decryptTokens(value: string, aad: string): StoredTokens {
    try {
      const tokens = JSON.parse(crypto.decrypt(value, aad)) as StoredTokens;
      if (!tokens || typeof tokens.accessToken !== "string" || !tokens.accessToken || typeof tokens.refreshToken !== "string" || !tokens.refreshToken || typeof tokens.userId !== "string" || !/^[1-9]\d*$/u.test(tokens.userId) || !Array.isArray(tokens.scopes) || !tokens.scopes.includes("shops_r") || tokens.scopes.length !== new Set(tokens.scopes).size || tokens.scopes.some((scope) => !(ETSY_SUPPORTED_SCOPES as readonly string[]).includes(scope)) || !Number.isFinite(Date.parse(tokens.expiresAt))) throw new Error();
      return tokens;
    } catch { throw new EtsyCredentialError(); }
  }
  function encryptTokens(tokens: StoredTokens, aad: string) { return crypto.encrypt(JSON.stringify(tokens), aad); }
  async function audit(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string, event: string, details: Prisma.InputJsonObject, at: Date) {
    const current = await getVerifiedWorkspaceActor(tx, actor);
    await tx.etsyConnectionEvent.create({ data: { shopId, workspaceId: access.id, actorId: current.id, actorName: current.name, event, details, createdAt: at } });
  }
  async function view(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string, sessionId?: string) {
    const localShop = await shop(tx, access.id, shopId); const at = now();
    const link = await tx.etsyShopConnection.findUnique({ where: { shopId } });
    const pendingHints = await tx.marketplaceConnection.findMany({ where: { workspaceId: access.id, shopId, marketplace: { equals: "etsy", mode: "insensitive" }, ...(link?.connectionId ? { id: { not: link.connectionId } } : {}) }, select: { id: true, externalShopId: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 20 });
    const latestAttempt = sessionId ? await tx.etsyOAuthAttempt.findFirst({ where: { shopId, workspaceId: access.id, actorId: actor.id, sessionHash: sessionHash(sessionId) }, orderBy: [{ generation: "desc" }, { createdAt: "desc" }, { id: "desc" }] }) : null;
    const currentAttempt = latestAttempt && latestAttempt.generation === link?.generation && latestAttempt.appFingerprint === appFingerprint;
    const candidate = currentAttempt && latestAttempt.status === "candidate" && latestAttempt.expiresAt > at && latestAttempt.discoveredShopId && latestAttempt.discoveredShopName && latestAttempt.discoveredUserId && latestAttempt.healthCheckedAt
      ? { attemptId: latestAttempt.id, shopId: latestAttempt.discoveredShopId, shopName: latestAttempt.discoveredShopName, userId: latestAttempt.discoveredUserId, expiresAt: latestAttempt.expiresAt, healthCheckedAt: latestAttempt.healthCheckedAt } : null;
    let candidateAllowed = true;
    if (candidate) { try { identityAllowed(candidate.userId); } catch { candidateAllowed = false; } }
    const deployment = etsyDeploymentSummary(configuration, actor.id);
    const appChanged = Boolean(link?.verifiedShopId && link.appFingerprint !== appFingerprint && link.status !== "disconnected");
    let knownIdentityAllowed = true;
    if (link?.etsyUserId) { try { identityAllowed(link.etsyUserId); } catch { knownIdentityAllowed = false; } }
    const identityRestricted = Boolean(link?.verifiedShopId && link.status !== "disconnected" && !knownIdentityAllowed);
    const status = appChanged || identityRestricted ? "reconnect_required" : link?.status === "connected" && link.encryptedTokens && link.verifiedShopId && link.connectionId && link.lastSuccessfulCheck ? "connected" : link?.status === "reconnect_required" ? "reconnect_required" : link?.status === "disconnected" ? "disconnected" : link || pendingHints.length ? "pending" : "not_connected";
    const operationInProgress = Boolean(link?.operationId && link.operationExpiresAt && link.operationExpiresAt > at);
    let listingGrants: string[] = [];
    if (link?.encryptedTokens && !appChanged) { try { listingGrants = decryptTokens(link.encryptedTokens, context("tokens", access.id, shopId)).scopes; } catch { /* Unreadable credentials grant no capability. */ } }
    const readApproved = ["shops_r", "listings_r"].every((scope) => configuration.deployment.approvedScopes.includes(scope));
    const stateApproved = readApproved && configuration.deployment.approvedScopes.includes("listings_w");
    const deleteApproved = readApproved && configuration.deployment.approvedScopes.includes("listings_d");
    const listingReady = status === "connected" && deployment.canInitiate && knownIdentityAllowed;
    const canRead = listingReady && readApproved && listingGrants.includes("listings_r");
    const permittedOrderReads = ETSY_RECEIPT_SCOPES.every((scope) => configuration.deployment.approvedScopes.includes(scope));
    let orderReadsGranted = false;
    if (link?.encryptedTokens && !appChanged) { try { orderReadsGranted = ETSY_RECEIPT_SCOPES.every((scope) => decryptTokens(link.encryptedTokens!, context("tokens", access.id, shopId)).scopes.includes(scope)); } catch { /* An unverifiable credential never grants order access. */ } }
    const orderReadStatus = !permittedOrderReads ? "app_not_permitted" : status !== "connected" ? "not_connected" : !orderReadsGranted || link?.checkOutcome === "receipts_forbidden" ? "reconnect_required" : "ready";
    const permittedDispatch = ETSY_SHIPMENT_SCOPES.every((scope) => configuration.deployment.approvedScopes.includes(scope)), endpointApproved = etsyShipmentEndpointApproval(configuration).approved;
    let dispatchGranted = false;
    if (link?.encryptedTokens && !appChanged) { try { dispatchGranted = ETSY_SHIPMENT_SCOPES.every((scope) => decryptTokens(link.encryptedTokens!, context("tokens", access.id, shopId)).scopes.includes(scope)); } catch { /* No readable grant means no notification permission. */ } }
    const dispatchStatus = !permittedDispatch ? "app_not_permitted" : !endpointApproved ? "endpoint_not_approved" : status !== "connected" ? "not_connected" : !dispatchGranted ? "consent_required" : link?.checkOutcome === "shipments_permission" ? "endpoint_unavailable" : "ready";
    const events = await tx.etsyConnectionEvent.findMany({ where: { shopId, workspaceId: access.id }, select: { id: true, event: true, actorName: true, createdAt: true, details: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20 });
    return {
      listingAccess: { canRead, canState: canRead && stateApproved && listingGrants.includes("listings_w"), canDelete: canRead && deleteApproved && listingGrants.includes("listings_d"), readApproved, stateApproved, deleteApproved },
      access, shop: localShop, connection: { status, verifiedShop: link?.verifiedShopId && link.verifiedShopName && link.etsyUserId ? { id: link.verifiedShopId, name: link.verifiedShopName, userId: link.etsyUserId } : null, lastSuccessfulCheck: link?.lastSuccessfulCheck ?? null, lastCheckAt: link?.lastCheckAt ?? null, checkOutcome: link?.checkOutcome ?? null, accessIssue: identityRestricted ? "app_not_permitted" : null, operationInProgress },
      ordersAccess: { permittedByDeployment: permittedOrderReads, granted: orderReadsGranted, status: orderReadStatus, message: orderReadStatus === "ready" ? "This verified shop has explicitly granted transactions_r for read-only order import." : orderReadStatus === "app_not_permitted" ? "Record this deployment's actual Etsy transactions_r approval before authorising order reads." : orderReadStatus === "not_connected" ? "Connect and verify the intended Etsy shop, with explicit order-read consent, before importing orders." : "Authorise order reads for this exact Etsy shop. Existing shop or listing consent alone cannot import orders." },
      dispatchAccess: { permittedByDeployment: permittedDispatch, endpointApproved, granted: dispatchGranted, status: dispatchStatus, message: dispatchStatus === "ready" ? "This exact shop has explicitly authorised shipment notifications. A successful Etsy shipment call marks the receipt shipped and emails its buyer." : dispatchStatus === "app_not_permitted" ? "Record this deployment's actual transactions_w approval before authorising shipment notifications." : dispatchStatus === "endpoint_not_approved" || dispatchStatus === "endpoint_unavailable" ? "Etsy must separately approve this app for createReceiptShipment. Commercial access and OAuth scopes alone cannot enable the restricted endpoint." : dispatchStatus === "not_connected" ? "Connect and verify this exact Etsy shop before authorising shipment notifications." : "Explicitly authorise transactions_w for this exact Etsy shop. Existing order reads and supplier release authority cannot notify its buyer." },
      pendingHints, candidate: candidate ? { ...candidate, accessIssue: candidateAllowed ? null : "app_not_permitted" } : null, attempt: latestAttempt ? { status: activeAttemptStatuses.includes(latestAttempt.status) && latestAttempt.expiresAt <= at ? "expired" : latestAttempt.status, failureReason: latestAttempt.failureReason } : null,
      deployment, actions: { canStart: deployment.canInitiate && !operationInProgress, canStartReceiptConsent: deployment.canInitiate && permittedOrderReads && !operationInProgress, canStartDispatchConsent: deployment.canInitiate && permittedDispatch && endpointApproved && !operationInProgress, canCheck: deployment.canInitiate && Boolean(link?.encryptedTokens) && !appChanged && knownIdentityAllowed && !operationInProgress, canDisconnect: Boolean(link && (link.status !== "disconnected" || currentAttempt && activeAttemptStatuses.includes(latestAttempt!.status))), canConfirm: Boolean(candidate && candidateAllowed && deployment.canInitiate && !operationInProgress) }, events,
    };
  }
  async function withOpenConnection<T>(actor: WorkspaceActor, workspaceId: string, work: (tx: Prisma.TransactionClient, access: WorkspaceAccess) => Promise<T>) {
    return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
      await assertHandoverConnectionOpen(tx, workspaceId);
      return work(tx, access);
    });
  }
  async function connectionOpen(actor: WorkspaceActor, workspaceId: string) {
    return withOpenConnection(actor, workspaceId, async () => undefined);
  }
  async function healthy(initial: StoredTokens, expectedShopId: string | null, beforeRequest?: () => Promise<void>) {
    let tokens = initial; let rotated = false; let identity: EtsyIdentity | null = null;
    try {
      identityAllowed(initial.userId);
      async function refresh() {
        await beforeRequest?.();
        const updated = storeTokens(await provider.refresh(tokens.refreshToken, tokens.scopes));
        if (updated.userId !== initial.userId) throw new EtsyProviderError("invalid_response");
        tokens = updated; rotated = true;
      }
      if (Date.parse(tokens.expiresAt) <= now().getTime() + 30_000) await refresh();
      try { await beforeRequest?.(); identity = await provider.verify(tokens.accessToken); }
      catch (error) { if (!(error instanceof EtsyProviderError) || error.kind !== "unauthorized" || rotated) throw error; await refresh(); await beforeRequest?.(); identity = await provider.verify(tokens.accessToken); }
      if (identity.userId !== tokens.userId) throw new EtsyProviderError("invalid_response");
      identityAllowed(identity.userId);
      if (expectedShopId && identity.shopId !== expectedShopId) throw new EtsyShopMismatchError();
      return { tokens, rotated, identity, error: null };
    } catch (error) { return { tokens, rotated, identity: null, error }; }
  }
  async function failAttempt(actor: WorkspaceActor, attempt: EtsyOAuthAttempt, code: FailureCode) {
    return withOpenConnection(actor, attempt.workspaceId, async (tx, access) => {
      const current = await tx.etsyOAuthAttempt.findUnique({ where: { id: attempt.id } });
      const link = await tx.etsyShopConnection.findUnique({ where: { shopId: attempt.shopId } });
      if (current && ["processing", "confirming"].includes(current.status) && link?.generation === attempt.generation) {
        await tx.etsyOAuthAttempt.update({ where: { id: attempt.id }, data: { status: "failed", failureReason: code, encryptedVerifier: null, encryptedCandidateTokens: null } });
        await audit(tx, access, actor, attempt.shopId, "consent_failed", { attemptId: attempt.id, reason: code }, now());
      }
      return callbackResult(attempt, code);
    });
  }
  async function importContext(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string) {
    const localShop = await shop(tx, access.id, shopId); initiate(actor);
    if (!configuration.deployment.approvedScopes.includes("listings_r")) throw new WorkspaceAccessError(403, "This deployment's recorded Etsy approval does not permit listing reads. Record the actual listings_r approval before importing.");
    const channel = await tx.shopConfiguration.findFirst({ where: { workspaceId: access.id, shopId }, select: { channel: true } });
    if (channel && channel.channel !== "etsy") throw new WorkspaceAccessError(409, "Choose a local Etsy shop before importing its listings.");
    const link = await tx.etsyShopConnection.findUnique({ where: { shopId } });
    if (!link?.connectionId || !link.verifiedShopId || !link.verifiedShopName || !link.etsyUserId || !link.encryptedTokens || link.status !== "connected" || link.appFingerprint !== appFingerprint) throw new WorkspaceAccessError(409, "Connect and verify this exact Etsy shop before importing its listings.");
    try { identityAllowed(link.etsyUserId); } catch { throw new WorkspaceAccessError(403, "The verified Etsy account is outside this deployment's permitted app access."); }
    const tokens = decryptTokens(link.encryptedTokens, context("tokens", access.id, shopId));
    if (tokens.userId !== link.etsyUserId) throw new EtsyCredentialError();
    if (!tokens.scopes.includes("listings_r")) throw new WorkspaceAccessError(409, "Reconnect this Etsy shop and grant listings_r before importing. An existing shops_r connection has not granted listing access.");
    return { localShop, link, tokens };
  }
  async function publishContext(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string) {
    const current = await importContext(tx, access, actor, shopId);
    if (!ETSY_PUBLISH_SCOPES.every((scope) => configuration.deployment.approvedScopes.includes(scope))) throw new WorkspaceAccessError(403, "This deployment has no recorded approval for Etsy listing writes. Record the actual listings_w approval before publication.");
    if (!ETSY_PUBLISH_SCOPES.every((scope) => current.tokens.scopes.includes(scope))) throw new WorkspaceAccessError(409, "Reconnect this exact Etsy shop and explicitly grant listings_w before publishing. Existing read consent does not authorise writes.");
    return current;
  }
  async function lifecycleContext(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string, purpose: EtsyListingConsentPurpose) {
    const current = await importContext(tx, access, actor, shopId);
    const required = ["shops_r", "listings_r", ...(purpose === "state" ? ["listings_w"] : purpose === "delete" ? ["listings_d"] : [])];
    if (!required.every((scope) => configuration.deployment.approvedScopes.includes(scope))) throw new WorkspaceAccessError(403, "This app has no recorded approval for the requested Etsy listing operation.");
    if (!required.every((scope) => current.tokens.scopes.includes(scope))) throw new WorkspaceAccessError(409, "Authorise the requested listing operation for this exact Etsy shop before continuing.");
    return current;
  }
  function listingStateContext(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string) { return lifecycleContext(tx, access, actor, shopId, "state"); }
  function listingDeleteContext(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string) { return lifecycleContext(tx, access, actor, shopId, "delete"); }
  async function receiptContext(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string) {
    const localShop = await shop(tx, access.id, shopId); initiate(actor);
    if (!ETSY_RECEIPT_SCOPES.every((scope) => configuration.deployment.approvedScopes.includes(scope))) throw new WorkspaceAccessError(403, "This deployment has no recorded transactions_r approval. Record the actual Etsy order-read approval before importing receipts.");
    const channel = await tx.shopConfiguration.findFirst({ where: { workspaceId: access.id, shopId }, select: { channel: true } });
    if (channel && channel.channel !== "etsy") throw new WorkspaceAccessError(409, "Choose the verified local Etsy shop before reading its orders.");
    const link = await tx.etsyShopConnection.findUnique({ where: { shopId } });
    if (!link?.connectionId || !link.verifiedShopId || !link.verifiedShopName || !link.etsyUserId || !link.encryptedTokens || link.status !== "connected" || link.appFingerprint !== appFingerprint) throw new WorkspaceAccessError(409, "Connect and verify this exact Etsy shop before reading its orders.");
    try { identityAllowed(link.etsyUserId); } catch { throw new WorkspaceAccessError(403, "The verified Etsy account is outside this deployment's permitted app access."); }
    const tokens = decryptTokens(link.encryptedTokens, context("tokens", access.id, shopId));
    if (tokens.userId !== link.etsyUserId) throw new EtsyCredentialError();
    if (!ETSY_RECEIPT_SCOPES.every((scope) => tokens.scopes.includes(scope))) throw new WorkspaceAccessError(409, "Authorise order reads for this exact Etsy shop. Existing shop or listing consent does not grant transactions_r.");
    return { localShop, link, tokens };
  }
  async function shipmentContext(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string) {
    const current = await receiptContext(tx, access, actor, shopId), issue = etsyShipmentConfigurationIssue(configuration);
    if (issue) throw new WorkspaceAccessError(403, issue);
    if (!ETSY_SHIPMENT_SCOPES.every((scope) => current.tokens.scopes.includes(scope))) throw new WorkspaceAccessError(409, "Explicitly authorise transactions_w for this exact shop before sending shipment notifications. Existing receipt reads cannot notify buyers.");
    return current;
  }
  function publishMetadata(shopId: string, current: Awaited<ReturnType<typeof publishContext>>): EtsyPublishContext { return { shopId, shopName: current.localShop.name, externalShopId: current.link.verifiedShopId!, externalShopName: current.link.verifiedShopName!, generation: current.link.generation, connectionId: current.link.connectionId! }; }
  async function withListingSession<S, T>(kind: "publication" | "sync" | "receipts" | "shipments" | "listing_state" | "listing_delete", actor: WorkspaceActor, workspaceId: string, shopId: string, expected: Pick<EtsyPublishContext, "connectionId" | "generation" | "externalShopId">, factory: (accessToken: string, context: EtsyPublishContext, hooks: { beforeRequest: () => Promise<void>; grantedScopes: readonly string[] }) => S, work: (session: S) => Promise<T>, guard?: () => Promise<void>): Promise<T> {
    const sessionContext = kind === "listing_state" ? listingStateContext : kind === "listing_delete" ? listingDeleteContext : kind === "publication" ? publishContext : kind === "shipments" ? shipmentContext : kind === "receipts" ? receiptContext : importContext;
    const requiredScopes: readonly string[] = kind === "listing_state" ? ["shops_r", "listings_r", "listings_w"] : kind === "listing_delete" ? ["shops_r", "listings_r", "listings_d"] : kind === "publication" ? ETSY_PUBLISH_SCOPES : kind === "shipments" ? ETSY_SHIPMENT_SCOPES : kind === "receipts" ? ETSY_RECEIPT_SCOPES : ["shops_r", "listings_r"], prefix = kind;
      // A durable worker may recover an expired provider lease only after its
      // own current job claim and exact approval have been checked independently.
      await guard?.();
      const claim = await withOpenConnection(actor, workspaceId, async (tx, access) => {
        const current = await sessionContext(tx, access, actor, shopId), at = now();
        if (!expected || current.link.connectionId !== expected.connectionId || current.link.generation !== expected.generation || current.link.verifiedShopId !== expected.externalShopId) throw new WorkspaceAccessError(409, "This publication belongs to an earlier Etsy connection context. Review it before making another provider request.");
        if (current.link.operationId && current.link.operationExpiresAt && current.link.operationExpiresAt > at) throw new WorkspaceAccessError(409, "An Etsy connection operation is already in progress. Retry this saved job after it finishes.");
        const expiredOperation = current.link.operationId;
        if (expiredOperation && (!guard || !current.link.operationExpiresAt || current.link.operationExpiresAt > at)) throw new WorkspaceAccessError(409, "An earlier Etsy operation ended without confirmation. Check this connection and reconcile the saved publication before continuing.");
        const operationId = randomUUID();
        await tx.etsyShopConnection.update({ where: { shopId }, data: { operationId, operationExpiresAt: new Date(at.getTime() + operationLifetime), updatedAt: at } });
        if (expiredOperation) await audit(tx, access, actor, shopId, prefix + "_lease_reclaimed", { previousOperationId: expiredOperation, etsyShopId: current.link.verifiedShopId, reason: "expired_with_current_durable_claim" }, at);
        return { ...current, operationId };
      });
      const health = await healthy(claim.tokens, claim.link.verifiedShopId, () => connectionOpen(actor, workspaceId));
      let operationError: unknown = health.error, result: T | undefined, workFailed = false;
      async function beforeRequest() {
        // The publishing service checks its durable job claim and exact current
        // approval independently; do not nest its workspace lock inside ours.
        await guard?.();
        await withOpenConnection(actor, workspaceId, async (tx, access) => {
          const current = await sessionContext(tx, access, actor, shopId), at = now(), link = current.link;
          if (link.operationId !== claim.operationId || link.generation !== claim.link.generation || link.credentialVersion !== claim.link.credentialVersion || link.connectionId !== claim.link.connectionId || link.verifiedShopId !== claim.link.verifiedShopId || !link.operationExpiresAt || link.operationExpiresAt <= at) throw new WorkspaceAccessError(409, "This publication lost its current Etsy operation lease. Reconcile its existing remote listing before continuing.");
          if (!requiredScopes.every((scope) => health.tokens.scopes.includes(scope))) throw new WorkspaceAccessError(409, "Etsy's refreshed consent no longer authorises listing writes. Reconnect this exact shop before continuing the saved job.");
          await tx.etsyShopConnection.update({ where: { shopId }, data: { operationExpiresAt: new Date(at.getTime() + operationLifetime), updatedAt: at } });
        });
      }
      if (!operationError && health.identity) {
        try {
          if (!requiredScopes.every((scope) => health.tokens.scopes.includes(scope))) throw new WorkspaceAccessError(409, "Etsy's refreshed consent no longer authorises listing writes. Reconnect before continuing the saved job.");
          result = await work(factory(health.tokens.accessToken, publishMetadata(shopId, claim), { beforeRequest, grantedScopes: health.tokens.scopes }));
        } catch (error) { operationError = error; workFailed = true; }
      }
      await withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); initiate(actor); identityAllowed(claim.link.etsyUserId!);
        const link = await tx.etsyShopConnection.findUnique({ where: { shopId } }), at = now();
        if (!link || link.operationId !== claim.operationId || link.generation !== claim.link.generation || link.credentialVersion !== claim.link.credentialVersion || link.connectionId !== claim.link.connectionId || link.verifiedShopId !== claim.link.verifiedShopId || !link.operationExpiresAt || link.operationExpiresAt <= at) throw new WorkspaceAccessError(409, "The publication's Etsy operation was superseded. Reconcile the saved remote evidence before continuing.");
        const receiptCredentialsLost = ["receipts", "shipments"].includes(kind) && operationError instanceof EtsyProviderError && ["unauthorized", "revoked"].includes(operationError.kind);
        const code = receiptCredentialsLost ? "credential_unusable" : health.error ? failure(health.error) : kind === "receipts" && operationError instanceof EtsyProviderError ? "receipts_" + operationError.kind : operationError instanceof EtsyPublishError ? operationError.kind === "outcome_unknown" ? prefix + "_outcome_unknown" : operationError.kind === "permission" ? prefix + "_permission" : operationError.kind === "validation" ? prefix + "_validation" : prefix + "_retryable" : operationError ? prefix + "_stopped" : "ok";
        const pause = receiptCredentialsLost || Boolean(health.error && ["credential_unusable", "shop_mismatch"].includes(failure(health.error)));
        await tx.etsyShopConnection.update({ where: { shopId }, data: { operationId: null, operationExpiresAt: null, checkOutcome: code, lastCheckAt: at, updatedAt: at,
          ...(pause ? { status: "reconnect_required", encryptedTokens: null, generation: { increment: 1 }, credentialVersion: { increment: 1 } } : health.rotated ? { encryptedTokens: encryptTokens(health.tokens, context("tokens", workspaceId, shopId)), credentialVersion: { increment: 1 } } : {}),
          ...(!health.error && health.identity ? { verifiedShopName: health.identity.shopName, lastSuccessfulCheck: at } : {}),
        } });
        if (pause && link.connectionId) await tx.marketplaceConnection.update({ where: { id: link.connectionId }, data: { status: "reconnect_required", updatedAt: at } });
        await audit(tx, access, actor, shopId, pause ? "credentials_paused" : operationError ? prefix + "_session_stopped" : prefix + "_session_checked", { etsyShopId: link.verifiedShopId, outcome: code }, at);
      });
      // This callback is trusted server-side worker code. Its domain errors
      // distinguish a held uncertain create from a retryable transport failure;
      // the worker sanitizes unknown errors before persisting or returning them.
      if (operationError) throw workFailed || operationError instanceof WorkspaceAccessError || operationError instanceof EtsyPublishError || operationError instanceof EtsyProviderError ? operationError : new EtsyPublishError("retryable", "session");
      return result as T;
  }
  function startConsent(actor: WorkspaceActor, workspaceId: string, shopId: string, sessionId: string, purpose: "connection" | "order_reads" | "shipment_notifications" | "listing_reads" | "listing_writes" | "listing_delete" | "catalogue") {
      return withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); initiate(actor); const boundSession = sessionHash(sessionId); const at = now();
        const previous = await tx.etsyShopConnection.findUnique({ where: { shopId } });
        if (previous?.operationId && previous.operationExpiresAt && previous.operationExpiresAt > at) throw new WorkspaceAccessError(409, "An Etsy connection check is already in progress. Retry after it finishes.");
        const previousScopes = previous?.encryptedTokens && previous.appFingerprint === appFingerprint ? decryptTokens(previous.encryptedTokens, context("tokens", workspaceId, shopId)).scopes : [];
        const scopes = purpose === "shipment_notifications" ? etsyDispatchConsentScopes(configuration, previousScopes) : purpose === "order_reads" ? etsyReceiptConsentScopes(configuration, previousScopes) : purpose === "listing_delete" ? etsyListingConsentScopes(configuration, "delete", previousScopes) : purpose === "listing_writes" ? etsyListingConsentScopes(configuration, "state", previousScopes) : purpose === "listing_reads" || (purpose === "catalogue" && configuration.deployment.approvedScopes.includes("listings_r")) ? etsyListingConsentScopes(configuration, "read", previousScopes) : [...new Set([...etsyConsentScopes(configuration), ...previousScopes])];
        if (scopes.some((scope) => !configuration.deployment.approvedScopes.includes(scope))) throw new WorkspaceAccessError(403, "The deployment's current approval cannot preserve this connection's granted permissions. Review app approval before reconnecting; the existing connection has been retained.");
        const link = await tx.etsyShopConnection.upsert({ where: { shopId }, create: { shopId, workspaceId, generation: 1, createdAt: at, updatedAt: at }, update: { generation: { increment: 1 }, operationId: null, operationExpiresAt: null, updatedAt: at } });
        await tx.etsyOAuthAttempt.updateMany({ where: { shopId, status: { in: activeAttemptStatuses } }, data: { status: "cancelled", encryptedVerifier: null, encryptedCandidateTokens: null, failureReason: "superseded" } });
        const id = randomUUID(); const state = randomBytes(32).toString("base64url"); const verifier = randomBytes(48).toString("base64url");

        await tx.etsyOAuthAttempt.create({ data: { id, shopId, workspaceId, actorId: actor.id, sessionHash: boundSession, stateHash: hash(state), appFingerprint, encryptedVerifier: crypto.encrypt(JSON.stringify({ verifier, scopes }), context("verifier", workspaceId, shopId, id)), generation: link.generation, expiresAt: new Date(at.getTime() + attemptLifetime), createdAt: at } });
        await audit(tx, access, actor, shopId, "consent_started", { attemptId: id, accessLevel: configuration.deployment.accessLevel, purpose }, at);
        return { authorizationUrl: provider.authorizationUrl({ state, codeVerifier: verifier, scopes }), attemptId: id };
      });
  }
  return {
    async startOnboarding(actor: WorkspaceActor, workspaceId: string, sessionId: string, existingShopId?: string) {
      const selected = await withOpenConnection(actor, workspaceId, async (tx, access) => {
        initiate(actor);
        if (existingShopId) {
          await shop(tx, workspaceId, existingShopId);
          const setup = await tx.shopConfiguration.findUnique({ where: { shopId: existingShopId }, select: { channel: true } });
          if (setup && setup.channel !== "etsy") throw new WorkspaceAccessError(409, "This local shop is configured for another marketplace. Choose an Etsy shop record before connecting.");
          return existingShopId;
        }
        const pending = await tx.shop.findFirst({ where: { workspaceId, etsyOnboarding: true }, select: { id: true } });
        if (pending) return pending.id;
        const connected = await tx.etsyShopConnection.findMany({ where: { workspaceId, status: "connected" }, select: { shopId: true }, take: 2 });
        if (connected.length === 1) return connected[0].shopId;
        const id = randomUUID();
        await tx.shop.create({ data: { id, workspaceId, ownerId: access.ownerId, name: "Etsy shop awaiting connection", etsyOnboarding: true } });
        return id;
      });
      const started = await startConsent(actor, workspaceId, selected, sessionId, "catalogue");
      return { ...started, shopId: selected };
    },
    get(actor: WorkspaceActor, workspaceId: string, shopId: string, sessionId?: string) { return withWorkspaceAccess(database, actor, workspaceId, "manage", (tx, access) => view(tx, access, actor, shopId, sessionId)); },
    assertLifecycleAllowed(actor: WorkspaceActor, workspaceId: string, shopId: string, purpose: EtsyListingConsentPurpose) {
      return withOpenConnection(actor, workspaceId, async (tx, access) => {
        const current = await lifecycleContext(tx, access, actor, shopId, purpose);
        return { ...publishMetadata(shopId, current), grantedScopes: [...current.tokens.scopes] };
      });
    },
    withLifecycleSession<S, T>(actor: WorkspaceActor, workspaceId: string, shopId: string, expected: Pick<EtsyPublishContext, "connectionId" | "generation" | "externalShopId">, purpose: EtsyListingConsentPurpose, factory: (token: string, context: EtsyPublishContext, hooks: { beforeRequest: () => Promise<void>; grantedScopes: readonly string[] }) => S, work: (session: S) => Promise<T>, guard?: () => Promise<void>): Promise<T> {
      return withListingSession(purpose === "delete" ? "listing_delete" : purpose === "state" ? "listing_state" : "sync", actor, workspaceId, shopId, expected, factory, work, guard);
    },
    assertPublishAllowed(actor: WorkspaceActor, workspaceId: string, shopId: string): Promise<EtsyPublishContext> {
      return withOpenConnection(actor, workspaceId, async (tx, access) => publishMetadata(shopId, await publishContext(tx, access, actor, shopId)));
    },
    withPublishSession<T>(actor: WorkspaceActor, workspaceId: string, shopId: string, expected: Pick<EtsyPublishContext, "connectionId" | "generation" | "externalShopId">, work: (session: EtsyPublishSession) => Promise<T>, guard?: () => Promise<void>): Promise<T> {
      return withListingSession("publication", actor, workspaceId, shopId, expected, (token, context, hooks) => publishingProvider.session(token, context, hooks), work, guard);
    },
    assertSyncAllowed(actor: WorkspaceActor, workspaceId: string, shopId: string): Promise<EtsyPublishContext> {
      return withOpenConnection(actor, workspaceId, async (tx, access) => publishMetadata(shopId, await importContext(tx, access, actor, shopId)));
    },
    withSyncSession<T>(actor: WorkspaceActor, workspaceId: string, shopId: string, expected: Pick<EtsyPublishContext, "connectionId" | "generation" | "externalShopId">, work: (session: EtsySyncSession) => Promise<T>, guard?: () => Promise<void>): Promise<T> {
      return withListingSession("sync", actor, workspaceId, shopId, expected, (token, context, hooks) => syncProvider.session(token, context, hooks), work, guard);
    },
    assertReceiptReadAllowed(actor: WorkspaceActor, workspaceId: string, shopId: string): Promise<EtsyReceiptContext> {
      return withOpenConnection(actor, workspaceId, async (tx, access) => { const current = await receiptContext(tx, access, actor, shopId); return { ...publishMetadata(shopId, current), etsyUserId: current.tokens.userId }; });
    },
    withReceiptSession<T>(actor: WorkspaceActor, workspaceId: string, shopId: string, expected: Pick<EtsyReceiptContext, "connectionId" | "generation" | "externalShopId">, work: (session: EtsyReceiptSession) => Promise<T>, guard?: () => Promise<void>): Promise<T> {
      return withListingSession("receipts", actor, workspaceId, shopId, expected, (token, context, hooks) => receiptProvider.session(token, { ...context, etsyUserId: token.split(".", 1)[0] }, hooks), work, guard);
    },
    withOrderDetailsSession<T>(actor: WorkspaceActor, workspaceId: string, shopId: string, expected: Pick<EtsyReceiptContext, "connectionId" | "generation" | "externalShopId">, work: (session: EtsyOrderDetailsSession) => Promise<T>, guard?: () => Promise<void>): Promise<T> {
      return withListingSession("receipts", actor, workspaceId, shopId, expected, (token, context, hooks) => orderDetailsProvider.session(token, { ...context, etsyUserId: token.split(".", 1)[0] }, hooks), work, guard);
    },
    assertShipmentAllowed(actor: WorkspaceActor, workspaceId: string, shopId: string): Promise<EtsyReceiptContext> {
      return withOpenConnection(actor, workspaceId, async (tx, access) => { const current = await shipmentContext(tx, access, actor, shopId); return { ...publishMetadata(shopId, current), etsyUserId: current.tokens.userId }; });
    },
    withShipmentSession<T>(actor: WorkspaceActor, workspaceId: string, shopId: string, expected: Pick<EtsyReceiptContext, "connectionId" | "generation" | "externalShopId">, work: (session: EtsyShipmentSession) => Promise<T>, guard?: () => Promise<void>): Promise<T> {
      return withListingSession("shipments", actor, workspaceId, shopId, expected, (token, context, hooks) => shipmentProvider.session(token, { ...context, etsyUserId: token.split(".", 1)[0] }, hooks), work, guard);
    },
    withShipmentReadSession<T>(actor: WorkspaceActor, workspaceId: string, shopId: string, expected: Pick<EtsyReceiptContext, "connectionId" | "generation" | "externalShopId">, work: (session: EtsyShipmentReadSession) => Promise<T>, guard?: () => Promise<void>): Promise<T> {
      // Reconciliation remains read-only when write consent or the restricted
      // endpoint is unavailable. The adapter separately refuses any POST.
      return withListingSession("receipts", actor, workspaceId, shopId, expected, (token, context, hooks) => {
        const session = shipmentProvider.session(token, { ...context, etsyUserId: token.split(".", 1)[0] }, { ...hooks, grantedScopes: hooks.grantedScopes.filter((scope) => (ETSY_RECEIPT_SCOPES as readonly string[]).includes(scope)) });
        return inheritPilotProviderSession({ context: session.context, getReceiptShipmentEvidence: session.getReceiptShipmentEvidence }, session);
      }, work, guard);
    },
    assertReadListingsAllowed(actor: WorkspaceActor, workspaceId: string, shopId: string) {
      return withOpenConnection(actor, workspaceId, async (tx, access) => {
        const { localShop, link } = await importContext(tx, access, actor, shopId);
        return { shopId, shopName: localShop.name, externalShopId: link.verifiedShopId!, externalShopName: link.verifiedShopName!, generation: link.generation, connectionId: link.connectionId! };
      });
    },
    async readListings(actor: WorkspaceActor, workspaceId: string, shopId: string, options?: { onProgress?: (progress: { phase: "listings" | "inventory"; fetched: number; checked: number; total: number | null }) => Promise<void> }): Promise<EtsyImportReadResult> {
      const claim = await withOpenConnection(actor, workspaceId, async (tx, access) => {
        const current = await importContext(tx, access, actor, shopId), at = now();
        if (current.link.operationId && current.link.operationExpiresAt && current.link.operationExpiresAt > at) throw new WorkspaceAccessError(409, "An Etsy connection operation is already in progress. Retry after it finishes.");
        if (current.link.operationId) throw new WorkspaceAccessError(409, "An earlier Etsy operation did not finish safely. Check the connection before importing again.");
        const operationId = randomUUID();
        await tx.etsyShopConnection.update({ where: { shopId }, data: { operationId, operationExpiresAt: new Date(at.getTime() + operationLifetime), updatedAt: at } });
        return { ...current, operationId };
      });
      async function beforeRequest() {
        await withOpenConnection(actor, workspaceId, async (tx, access) => {
          initiate(actor); identityAllowed(claim.link.etsyUserId!);
          if (!configuration.deployment.approvedScopes.includes("listings_r")) throw new WorkspaceAccessError(403, "The deployment no longer permits listing reads.");
          const link = await tx.etsyShopConnection.findUnique({ where: { shopId } }), at = now();
          if (!link || link.status !== "connected" || link.operationId !== claim.operationId || link.generation !== claim.link.generation || link.credentialVersion !== claim.link.credentialVersion || link.connectionId !== claim.link.connectionId || link.verifiedShopId !== claim.link.verifiedShopId || !link.operationExpiresAt || link.operationExpiresAt <= at) throw new WorkspaceAccessError(409, "This Etsy import lost its current connection context. Start a fresh preview.");
          await tx.etsyShopConnection.update({ where: { shopId }, data: { operationExpiresAt: new Date(at.getTime() + operationLifetime), updatedAt: at } });
          await shop(tx, access.id, shopId);
        });
      }
      let health = await healthy(claim.tokens, claim.link.verifiedShopId, () => connectionOpen(actor, workspaceId)), listings: EtsyImportReadResult["listings"] | null = null, readError: unknown = health.error;
      if (!readError && health.identity) {
        try {
          if (!health.tokens.scopes.includes("listings_r")) throw new WorkspaceAccessError(409, "Etsy's refreshed grant no longer includes listings_r. Reconnect before importing.");
          try { listings = await listingReader.read(health.tokens.accessToken, claim.link.verifiedShopId!, { beforeRequest, onProgress: options?.onProgress }); }
          catch (error) {
            if (!(error instanceof EtsyProviderError) || error.kind !== "unauthorized" || health.rotated) throw error;
            await connectionOpen(actor, workspaceId);
            const refreshed = storeTokens(await provider.refresh(health.tokens.refreshToken, health.tokens.scopes));
            if (refreshed.userId !== claim.tokens.userId) throw new EtsyProviderError("invalid_response");
            health = { ...await healthy(refreshed, claim.link.verifiedShopId, () => connectionOpen(actor, workspaceId)), rotated: true };
            if (health.error || !health.identity) throw health.error ?? new EtsyProviderError("invalid_response");
            if (!health.tokens.scopes.includes("listings_r")) throw new WorkspaceAccessError(409, "Etsy's refreshed grant no longer includes listings_r. Reconnect before importing.");
            listings = await listingReader.read(health.tokens.accessToken, claim.link.verifiedShopId!, { beforeRequest, onProgress: options?.onProgress });
          }
        } catch (error) { readError = error; }
      }
      const finished = await withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); initiate(actor); identityAllowed(claim.link.etsyUserId!);
        if (!configuration.deployment.approvedScopes.includes("listings_r")) throw new WorkspaceAccessError(403, "The deployment no longer permits listing reads.");
        const link = await tx.etsyShopConnection.findUnique({ where: { shopId } }), at = now();
        if (!link || link.status !== "connected" || link.operationId !== claim.operationId || link.generation !== claim.link.generation || link.credentialVersion !== claim.link.credentialVersion || link.connectionId !== claim.link.connectionId || link.verifiedShopId !== claim.link.verifiedShopId || !link.operationExpiresAt || link.operationExpiresAt <= at) throw new WorkspaceAccessError(409, "This Etsy import was superseded. Its incomplete fetch was not staged.");
        const code = readError ? failure(readError) : null, pause = code === "credential_unusable" || code === "shop_mismatch";
        await tx.etsyShopConnection.update({ where: { shopId }, data: { operationId: null, operationExpiresAt: null, checkOutcome: code ?? "ok", lastCheckAt: at, updatedAt: at, ...(pause ? { status: "reconnect_required", encryptedTokens: null, generation: { increment: 1 }, credentialVersion: { increment: 1 } } : health.rotated ? { encryptedTokens: encryptTokens(health.tokens, context("tokens", workspaceId, shopId)), credentialVersion: { increment: 1 } } : {}), ...(!readError && health.identity ? { verifiedShopName: health.identity.shopName, lastSuccessfulCheck: at } : {}) } });
        if (pause && link.connectionId) await tx.marketplaceConnection.update({ where: { id: link.connectionId }, data: { status: "reconnect_required", updatedAt: at } });
        await audit(tx, access, actor, shopId, pause ? "credentials_paused" : readError ? "listing_read_retryable" : "listings_read", { etsyShopId: link.verifiedShopId, ...(code ? { reason: code } : {}) }, at);
        return { shopId, shopName: claim.localShop.name, externalShopId: link.verifiedShopId!, externalShopName: health.identity?.shopName ?? link.verifiedShopName!, generation: link.generation, connectionId: link.connectionId!, listings: listings ?? [] };
      });
      if (readError) throw readError instanceof WorkspaceAccessError || readError instanceof EtsyProviderError ? readError : new EtsyProviderError("transient");
      if (!listings) throw new EtsyProviderError("invalid_response");
      return finished;
    },
    start(actor: WorkspaceActor, workspaceId: string, shopId: string, sessionId: string) { return startConsent(actor, workspaceId, shopId, sessionId, "connection"); },
    startListingReadConsent(actor: WorkspaceActor, workspaceId: string, shopId: string, sessionId: string) { return startConsent(actor, workspaceId, shopId, sessionId, "listing_reads"); },
    startListingWriteConsent(actor: WorkspaceActor, workspaceId: string, shopId: string, sessionId: string) { return startConsent(actor, workspaceId, shopId, sessionId, "listing_writes"); },
    startListingDeleteConsent(actor: WorkspaceActor, workspaceId: string, shopId: string, sessionId: string) { return startConsent(actor, workspaceId, shopId, sessionId, "listing_delete"); },
    startReceiptConsent(actor: WorkspaceActor, workspaceId: string, shopId: string, sessionId: string) { return startConsent(actor, workspaceId, shopId, sessionId, "order_reads"); },
    startDispatchConsent(actor: WorkspaceActor, workspaceId: string, shopId: string, sessionId: string) { return startConsent(actor, workspaceId, shopId, sessionId, "shipment_notifications"); },
    async callback(actor: WorkspaceActor, sessionId: string, input: unknown): Promise<CallbackResult> {
      const data = fields(input, ["state", "code", "error"]); const boundSession = sessionHash(sessionId);
      if (typeof data.state !== "string" || !/^[A-Za-z0-9_-]{43,128}$/u.test(data.state)) throw new WorkspaceAccessError(400, "The Etsy consent attempt is unavailable. Start a new connection attempt.");
      const located = await database.etsyOAuthAttempt.findUnique({ where: { stateHash: hash(data.state) } });
      if (!located || located.actorId !== actor.id || located.sessionHash !== boundSession) throw new WorkspaceAccessError(403, "Use the same verified account and sign-in session that started Etsy consent.");
      const claim = await withOpenConnection(actor, located.workspaceId, async (tx, access) => {
        const attempt = await tx.etsyOAuthAttempt.findUniqueOrThrow({ where: { id: located.id } }); await shop(tx, access.id, attempt.shopId);
        if (attempt.actorId !== actor.id || attempt.sessionHash !== boundSession || attempt.status !== "pending" || attempt.consumedAt) throw new WorkspaceAccessError(409, "This Etsy consent callback was already used. Start a new attempt.");
        const link = await tx.etsyShopConnection.findUnique({ where: { shopId: attempt.shopId } }); const at = now();
        const reason: FailureCode | null = attempt.expiresAt <= at ? "expired" : link?.generation !== attempt.generation || attempt.appFingerprint !== appFingerprint ? "superseded" : data.error ? "consent_denied" : typeof data.code !== "string" || !data.code ? "invalid_callback" : null;
        await tx.etsyOAuthAttempt.update({ where: { id: attempt.id }, data: { consumedAt: at, status: reason ? "failed" : "processing", ...(reason ? { failureReason: reason, encryptedVerifier: null } : {}) } });
        if (reason) { await audit(tx, access, actor, attempt.shopId, "consent_failed", { attemptId: attempt.id, reason }, at); return { attempt, reason, link }; }
        initiate(actor); return { attempt, reason: null, link };
      });
      if (claim.reason) return callbackResult(claim.attempt, claim.reason);
      try {
        const storedVerifier = crypto.decrypt(claim.attempt.encryptedVerifier!, context("verifier", claim.attempt.workspaceId, claim.attempt.shopId, claim.attempt.id));
        // Legacy attempts contained only the verifier and requested shops_r.
        const bound = storedVerifier.startsWith("{") ? JSON.parse(storedVerifier) as { verifier: string; scopes: string[] } : { verifier: storedVerifier, scopes: ["shops_r"] };
        if (typeof bound.verifier !== "string" || !Array.isArray(bound.scopes) || !bound.scopes.includes("shops_r") || bound.scopes.length !== new Set(bound.scopes).size || bound.scopes.some((scope) => !(ETSY_SUPPORTED_SCOPES as readonly string[]).includes(scope))) throw new EtsyCredentialError();
        await connectionOpen(actor, claim.attempt.workspaceId);
        const tokens = storeTokens(await provider.exchange({ code: data.code as string, codeVerifier: bound.verifier, scopes: bound.scopes }));
        const health = await healthy(tokens, claim.link?.verifiedShopId ?? null, () => connectionOpen(actor, claim.attempt.workspaceId));
        if (health.error || !health.identity) return failAttempt(actor, claim.attempt, failure(health.error));
        return withOpenConnection(actor, claim.attempt.workspaceId, async (tx, access) => {
          initiate(actor); identityAllowed(health.identity!.userId); const at = now();
          const attempt = await tx.etsyOAuthAttempt.findUniqueOrThrow({ where: { id: claim.attempt.id } }); const link = await tx.etsyShopConnection.findUnique({ where: { shopId: attempt.shopId } });
          if (attempt.status !== "processing" || link?.generation !== attempt.generation || attempt.expiresAt <= at) return callbackResult(attempt, "superseded");
          if (link.verifiedShopId && link.verifiedShopId !== health.identity!.shopId) throw new EtsyShopMismatchError();
          await tx.etsyOAuthAttempt.update({ where: { id: attempt.id }, data: { status: "candidate", encryptedVerifier: null, encryptedCandidateTokens: encryptTokens(health.tokens, context("candidate", access.id, attempt.shopId, attempt.id)), discoveredShopId: health.identity!.shopId, discoveredShopName: health.identity!.shopName, discoveredUserId: health.identity!.userId, healthCheckedAt: at } });
          await audit(tx, access, actor, attempt.shopId, "shop_discovered", { attemptId: attempt.id, etsyShopId: health.identity!.shopId }, at);
          return callbackResult(attempt, "confirm_shop");
        });
      } catch (error) { return failAttempt(actor, claim.attempt, failure(error)); }
    },
    async confirm(actor: WorkspaceActor, workspaceId: string, shopId: string, sessionId: string, input: unknown) {
      const data = fields(input, ["attemptId"]); const id = attemptId(data.attemptId); const boundSession = sessionHash(sessionId);
      const claim = await withOpenConnection(actor, workspaceId, async (tx) => {
        await shop(tx, workspaceId, shopId); initiate(actor); const attempt = await tx.etsyOAuthAttempt.findFirst({ where: { id, shopId, workspaceId, actorId: actor.id, sessionHash: boundSession } });
        if (!attempt) throw new WorkspaceAccessError(403, "Confirm Etsy consent from its initiating shop and sign-in session.");
        const link = await tx.etsyShopConnection.findUniqueOrThrow({ where: { shopId } });
        if (attempt.status === "bound") return { attempt, link, alreadyBound: true };
        if (attempt.status !== "candidate" || attempt.expiresAt <= now() || link.generation !== attempt.generation || attempt.appFingerprint !== appFingerprint || !attempt.encryptedCandidateTokens) throw new WorkspaceAccessError(409, "This Etsy shop confirmation is no longer current. Start a new consent attempt.");
        try { identityAllowed(attempt.discoveredUserId!); }
        catch { throw new WorkspaceAccessError(403, "The discovered Etsy account is outside this deployment's permitted app access. No stored candidate credential was used."); }
        if (link.operationId && link.operationExpiresAt && link.operationExpiresAt > now()) throw new WorkspaceAccessError(409, "A connection operation is already in progress.");
        await tx.etsyOAuthAttempt.update({ where: { id }, data: { status: "confirming" } });
        return { attempt, link, alreadyBound: false };
      });
      if (claim.alreadyBound) return this.get(actor, workspaceId, shopId, sessionId);
      let health: Awaited<ReturnType<typeof healthy>>;
      try { health = await healthy(decryptTokens(claim.attempt.encryptedCandidateTokens!, context("candidate", workspaceId, shopId, id)), claim.link.verifiedShopId ?? claim.attempt.discoveredShopId, () => connectionOpen(actor, workspaceId)); }
      catch (error) { await failAttempt(actor, claim.attempt, failure(error)); return this.get(actor, workspaceId, shopId, sessionId); }
      return withOpenConnection(actor, workspaceId, async (tx, access) => {
        const localShop = await shop(tx, workspaceId, shopId); initiate(actor); const attempt = await tx.etsyOAuthAttempt.findUniqueOrThrow({ where: { id } }); const link = await tx.etsyShopConnection.findUniqueOrThrow({ where: { shopId } }); const at = now();
        if (attempt.status !== "confirming" || link.generation !== attempt.generation || attempt.expiresAt <= at) throw new WorkspaceAccessError(409, "This Etsy confirmation was superseded. Start a current consent attempt.");
        if (health.error || !health.identity) {
          const code = failure(health.error); const retryable = ["provider_unavailable", "provider_forbidden"].includes(code);
          await tx.etsyOAuthAttempt.update({ where: { id }, data: { status: retryable ? "candidate" : "failed", failureReason: code, encryptedCandidateTokens: retryable ? encryptTokens(health.tokens, context("candidate", workspaceId, shopId, id)) : null } });
          await audit(tx, access, actor, shopId, "confirmation_failed", { reason: code, attemptId: id }, at); return view(tx, access, actor, shopId, sessionId);
        }
        identityAllowed(health.identity.userId);
        if (health.identity.shopId !== attempt.discoveredShopId || link.verifiedShopId && link.verifiedShopId !== health.identity.shopId) throw new WorkspaceAccessError(409, "Etsy returned a different shop. Reconnect the shop originally verified for this local shop.");
        const conflict = await tx.marketplaceConnection.findFirst({ where: { ownerId: access.ownerId, marketplace: { equals: "etsy", mode: "insensitive" }, externalShopId: health.identity.shopId, shopId: { not: shopId } }, select: { id: true } });
        if (conflict) { await tx.etsyOAuthAttempt.update({ where: { id }, data: { status: "failed", failureReason: "shop_mismatch", encryptedCandidateTokens: null } }); await audit(tx, access, actor, shopId, "confirmation_failed", { reason: "shop_mismatch", attemptId: id }, at); return view(tx, access, actor, shopId, sessionId); }
        let metadata = link.connectionId ? await tx.marketplaceConnection.findUnique({ where: { id: link.connectionId } }) : await tx.marketplaceConnection.findFirst({ where: { shopId, workspaceId, marketplace: "etsy", externalShopId: health.identity.shopId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
        if (!metadata) metadata = await tx.marketplaceConnection.create({ data: { id: randomUUID(), shopId, workspaceId, ownerId: access.ownerId, marketplace: "etsy", externalShopId: health.identity.shopId, status: "connected", createdAt: at, updatedAt: at } });
        else await tx.marketplaceConnection.update({ where: { id: metadata.id }, data: { status: "connected", updatedAt: at } });
        await tx.etsyShopConnection.update({ where: { shopId }, data: { connectionId: metadata.id, verifiedShopId: health.identity.shopId, verifiedShopName: health.identity.shopName, etsyUserId: health.identity.userId, appFingerprint, status: "connected", encryptedTokens: encryptTokens(health.tokens, context("tokens", workspaceId, shopId)), credentialVersion: { increment: 1 }, generation: { increment: 1 }, operationId: null, operationExpiresAt: null, lastSuccessfulCheck: at, lastCheckAt: at, checkOutcome: "ok", updatedAt: at } });
        if (localShop.etsyOnboarding) await tx.shop.update({ where: { id: shopId }, data: { name: health.identity.shopName, etsyOnboarding: false } });
        await tx.etsyOAuthAttempt.update({ where: { id }, data: { status: "bound", encryptedCandidateTokens: null, failureReason: null } });
        await audit(tx, access, actor, shopId, "connected", { etsyShopId: health.identity.shopId, accessLevel: configuration.deployment.accessLevel, approvalReference: configuration.deployment.approvalReference }, at);
        return view(tx, access, actor, shopId, sessionId);
      });
    },
    async check(actor: WorkspaceActor, workspaceId: string, shopId: string) {
      const claim = await withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); initiate(actor); const link = await tx.etsyShopConnection.findUnique({ where: { shopId } }); const at = now();
        if (!link?.encryptedTokens || link.status !== "connected" || !link.verifiedShopId) throw new WorkspaceAccessError(409, "Reconnect Etsy before checking this shop.");
        // App-access changes must gate known identities before any stored
        // credential is decrypted or sent to Etsy, not after the health call.
        try { identityAllowed(link.etsyUserId!); }
        catch { throw new WorkspaceAccessError(403, "The verified Etsy account is outside this deployment's permitted app access. Restore matching approval or use permitted consent for the original shop."); }
        if (link.operationId && link.operationExpiresAt && link.operationExpiresAt > at) return { link, operationId: null };
        if (link.operationId || link.appFingerprint !== appFingerprint) {
          await tx.etsyShopConnection.update({ where: { shopId }, data: { status: "reconnect_required", encryptedTokens: null, operationId: null, operationExpiresAt: null, generation: { increment: 1 }, credentialVersion: { increment: 1 }, checkOutcome: "credential_unusable", lastCheckAt: at, updatedAt: at } });
          if (link.connectionId) await tx.marketplaceConnection.update({ where: { id: link.connectionId }, data: { status: "reconnect_required", updatedAt: at } });
          await audit(tx, access, actor, shopId, "credentials_paused", { reason: "credential_unusable", etsyShopId: link.verifiedShopId }, at); return { link, operationId: null };
        }
        const operationId = randomUUID(); await tx.etsyShopConnection.update({ where: { shopId }, data: { operationId, operationExpiresAt: new Date(at.getTime() + operationLifetime), updatedAt: at } }); return { link, operationId };
      });
      if (!claim.operationId) return this.get(actor, workspaceId, shopId);
      let health: Awaited<ReturnType<typeof healthy>>;
      try { health = await healthy(decryptTokens(claim.link.encryptedTokens!, context("tokens", workspaceId, shopId)), claim.link.verifiedShopId, () => connectionOpen(actor, workspaceId)); }
      catch (error) { health = { tokens: null as unknown as StoredTokens, rotated: false, identity: null, error }; }
      return withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); const link = await tx.etsyShopConnection.findUnique({ where: { shopId } }); const at = now();
        if (!link || link.operationId !== claim.operationId || link.generation !== claim.link.generation || link.credentialVersion !== claim.link.credentialVersion) return view(tx, access, actor, shopId);
        const code = health.error ? failure(health.error) : null; const pause = code === "credential_unusable" || code === "shop_mismatch";
        if (!health.error && health.identity) { initiate(actor); identityAllowed(health.identity.userId); }
        await tx.etsyShopConnection.update({ where: { shopId }, data: { operationId: null, operationExpiresAt: null, lastCheckAt: at, checkOutcome: code ?? "ok", updatedAt: at, ...(pause ? { status: "reconnect_required", encryptedTokens: null, credentialVersion: { increment: 1 } } : health.rotated ? { encryptedTokens: encryptTokens(health.tokens, context("tokens", workspaceId, shopId)), credentialVersion: { increment: 1 } } : {}), ...(!health.error && health.identity ? { lastSuccessfulCheck: at, verifiedShopName: health.identity.shopName, etsyUserId: health.identity.userId, status: "connected" } : {}) } });
        if (link.connectionId && (pause || !health.error)) await tx.marketplaceConnection.update({ where: { id: link.connectionId }, data: { status: pause ? "reconnect_required" : "connected", updatedAt: at } });
        await audit(tx, access, actor, shopId, pause ? "credentials_paused" : health.error ? "check_retryable" : "connection_checked", { etsyShopId: link.verifiedShopId, ...(code ? { reason: code } : {}) }, at);
        return view(tx, access, actor, shopId);
      });
    },
    disconnect(actor: WorkspaceActor, workspaceId: string, shopId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        await shop(tx, workspaceId, shopId); const link = await tx.etsyShopConnection.findUnique({ where: { shopId } }); const at = now();
        const cancelled = await tx.etsyOAuthAttempt.updateMany({ where: { shopId, status: { in: activeAttemptStatuses } }, data: { status: "cancelled", encryptedVerifier: null, encryptedCandidateTokens: null, failureReason: "superseded" } });
        if (link && (link.status !== "disconnected" || link.encryptedTokens || cancelled.count)) {
          await tx.etsyShopConnection.update({ where: { shopId }, data: { status: "disconnected", encryptedTokens: null, operationId: null, operationExpiresAt: null, credentialVersion: { increment: 1 }, generation: { increment: 1 }, updatedAt: at } });
          if (link.connectionId) await tx.marketplaceConnection.update({ where: { id: link.connectionId }, data: { status: "disconnected", updatedAt: at } });
          await audit(tx, access, actor, shopId, "disconnected", { etsyShopId: link.verifiedShopId }, at);
        }
        return view(tx, access, actor, shopId);
      });
    },
  };
}
