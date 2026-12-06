import "server-only";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient, type SupplierAccountConnection, type SupplierShopFulfilment } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertPrintShrimpApiKey, PrintShrimpProviderError, type PrintShrimpProvider, type PrintShrimpVerification } from "@/lib/supplier-connections/provider";
import { PrintShrimpCredentialError, type PrintShrimpCrypto } from "@/lib/supplier-connections/crypto";
import { evaluateSupplierRelease } from "@/lib/supplier-connections/holds";
import {
  emptySupplierConfiguration, SUPPLIER_FUNDING_MAX_LIFETIME_MS, SUPPLIER_HEALTH_TTL_MS, SupplierConnectionValidationError,
  supplierConnectionChoice as choice, supplierConnectionFields as fields, supplierConnectionHash as hash,
  supplierConnectionText as text, supplierConnectionTime as time, supplierConnectionUuid as uuid, supplierConnectionVersion as version,
  type SupplierAccountRecord, type SupplierConnectionOptions, type SupplierConnectionView, type SupplierFundingResolution,
  type SupplierPerson, type SupplierRoutingConfirmation, type SupplierShopConfiguration, type SupplierReleaseDecision,
} from "@/lib/supplier-connections/policy";
export type { SupplierConnectionView, SupplierConnectionOptions, SupplierAccountRecord, SupplierShopConfiguration, SupplierReleaseDecision } from "@/lib/supplier-connections/policy";

const providerName = "printshrimp";
const operationLifetime = 90_000;
const unsupportedFunding = { status: "unverified", reason: "unsupported" } as const;
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
function context(workspaceId: string, connectionId: string, generation: number) { return JSON.stringify([workspaceId, connectionId, generation]); }
function safeName(value: string) { return /psk_live_/iu.test(value) ? "Workspace member" : value; }
function optionalText(value: unknown, field: string) { return value === undefined || value === null || value === "" || typeof value === "string" && !value.trim() ? "" : text(value, field); }
async function shop(tx: Prisma.TransactionClient, workspaceId: string, shopId: string) {
  if (typeof shopId !== "string" || !shopId || shopId.length > 200) throw new WorkspaceAccessError(404, "Shop not found in this workspace.");
  const row = await tx.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true, name: true, configuration: { select: { channel: true } } } });
  if (!row) throw new WorkspaceAccessError(404, "Shop not found in this workspace.");
  return { id: row.id, name: row.name, marketplace: row.configuration?.channel ?? null };
}
async function account(tx: Prisma.TransactionClient, workspaceId: string) { return tx.supplierAccountConnection.findUnique({ where: { workspaceId_provider: { workspaceId, provider: providerName } } }); }
function configuration(row: SupplierShopFulfilment | null): SupplierShopConfiguration {
  if (!row) return { ...emptySupplierConfiguration };
  return { version: row.version, settingsVersion: row.settingsVersion, connectionId: row.connectionId, submissionOwner: row.submissionOwner, paymentOwner: row.paymentOwner, paymentMode: row.paymentMode as SupplierShopConfiguration["paymentMode"], fallbackOwnerId: row.fallbackOwnerId, submissionRoute: row.submissionRoute as SupplierShopConfiguration["submissionRoute"], directForwarding: row.directForwarding as SupplierShopConfiguration["directForwarding"], routingConfirmation: row.routingConfirmation as unknown as SupplierRoutingConfirmation | null, fundingResolution: row.fundingResolution as unknown as SupplierFundingResolution | null };
}
function accountRecord(row: SupplierAccountConnection | null, at: Date): SupplierAccountRecord | null {
  if (!row) return null;
  return { id: row.id, provider: "printshrimp", accountReference: row.accountReference, accountIdentityVerified: false, status: row.status as SupplierAccountRecord["status"], permissions: row.permissions as unknown as PrintShrimpVerification["permissions"], capabilities: row.capabilities as unknown as PrintShrimpVerification["capabilities"] | null, providerFunding: row.providerFunding as unknown as PrintShrimpVerification["funding"], generation: row.generation, lastSuccessfulCheck: row.lastSuccessfulCheck, lastCheckAt: row.lastCheckAt, checkOutcome: row.checkOutcome, operationInProgress: Boolean(row.operationId && row.operationExpiresAt && row.operationExpiresAt > at) };
}
async function people(tx: Prisma.TransactionClient, access: WorkspaceAccess): Promise<SupplierPerson[]> {
  const rows = await tx.user.findMany({ where: { emailVerified: true, banned: false, OR: [{ id: access.ownerId, role: "seller" }, { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "operator" } } }] }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  return rows.map((person) => ({ id: person.id, name: safeName(person.name), active: true }));
}
async function fallback(tx: Prisma.TransactionClient, id: string | null, choices: SupplierPerson[]): Promise<SupplierPerson | null> {
  if (!id) return null; const current = choices.find((person) => person.id === id); if (current) return current;
  const old = await tx.user.findUnique({ where: { id }, select: { id: true, name: true } });
  return { id, name: old ? safeName(old.name) : "Former workspace member", active: false };
}
function providerFailure(error: unknown) {
  if (error instanceof PrintShrimpProviderError) return error.kind;
  if (error instanceof PrintShrimpCredentialError) return "credential_unusable";
  return "provider_unavailable";
}
function verification(value: PrintShrimpVerification): Pick<PrintShrimpVerification, "permissions" | "capabilities" | "funding"> {
  if (!value || !Array.isArray(value.permissions) || value.permissions.length > 10 || value.permissions.some((permission) => !permission || !["pricing:read", "orders:create"].includes(permission.action) || !["checked", "documented_full_key"].includes(permission.basis))) throw new PrintShrimpProviderError("invalid_response");
  const caps = value.capabilities;
  if (!caps || ["accountIdentity", "permissionIntrospection", "walletBalance", "paymentState", "integrationRouting"].some((key) => typeof caps[key as keyof typeof caps] !== "boolean")) throw new PrintShrimpProviderError("invalid_response");
  const funding = value.funding;
  if (!funding || !(funding.status === "unverified" && funding.reason === "unsupported" || funding.status === "confirmed" && funding.reason === "verified_by_provider" || funding.status === "failed" && ["insufficient_funds", "payment_unavailable"].includes(funding.reason))) throw new PrintShrimpProviderError("invalid_response");
  return { permissions: value.permissions.map((permission) => ({ action: permission.action, basis: permission.basis })), capabilities: { accountIdentity: caps.accountIdentity, permissionIntrospection: caps.permissionIntrospection, walletBalance: caps.walletBalance, paymentState: caps.paymentState, integrationRouting: caps.integrationRouting }, funding: { status: funding.status, reason: funding.reason } as PrintShrimpVerification["funding"] };
}

export function createSupplierConnectionService(options: { database: PrismaClient; provider: PrintShrimpProvider; crypto: PrintShrimpCrypto; now?: () => Date; healthTtlMs?: number }) {
  const { database, provider, crypto } = options, healthTtlMs = options.healthTtlMs ?? SUPPLIER_HEALTH_TTL_MS;
  if (!Number.isSafeInteger(healthTtlMs) || healthTtlMs < 1 || healthTtlMs > SUPPLIER_HEALTH_TTL_MS) throw new Error("Use a supplier health lifetime of at most 24 hours.");
  function now() { const at = new Date((options.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new SupplierConnectionValidationError("time", "Use a valid server time."); return at; }
  async function withOpenConnection<T>(actor: WorkspaceActor, workspaceId: string, work: (tx: Prisma.TransactionClient, access: WorkspaceAccess) => Promise<T>) {
    return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
      await assertHandoverConnectionOpen(tx, workspaceId);
      return work(tx, access);
    });
  }
  async function connectionOpen(actor: WorkspaceActor, workspaceId: string) {
    return withOpenConnection(actor, workspaceId, async () => undefined);
  }
  function credentialReadable(row: SupplierAccountConnection | null) { if (!row?.encryptedCredential) return false; try { const key = crypto.decrypt(row.encryptedCredential, context(row.workspaceId, row.id, row.generation)); assertPrintShrimpApiKey(key); return true; } catch { return false; } }
  async function event(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string | null, connectionId: string | null, name: string, details: Prisma.InputJsonObject, at: Date) {
    const person = await getVerifiedWorkspaceActor(tx, actor);
    await tx.supplierConnectionEvent.create({ data: { workspaceId: access.id, shopId, connectionId, actorId: person.id, actorName: safeName(person.name), event: name, details, createdAt: at } });
  }
  async function view(tx: Prisma.TransactionClient, access: WorkspaceAccess, shopId: string, at: Date): Promise<SupplierConnectionView> {
    const local = await shop(tx, access.id, shopId), stored = await account(tx, access.id), accountView = accountRecord(stored, at);
    const current = configuration(await tx.supplierShopFulfilment.findUnique({ where: { shopId } }));
    const choices = await people(tx, access), responsible = await fallback(tx, current.fallbackOwnerId, choices);
    // Auto-payment is an account-wide supplier setting. Retained observations
    // survive changes to or removal of the shop which reported them. Never
    // fall back to an older favourable observation when the newest one expires.
    let accountAutoPayment: SupplierReleaseDecision["accountAutoPayment"] = { status: "unverified", checkedAt: null, expiresAt: null };
    if (stored) {
      const observations = await tx.$queryRaw<{ setting_count: bigint; setting: string | null; checked_at: Date | null; expires_at: Date | null }[]>`
        WITH observations AS (
          SELECT details->>'autoPayment' AS setting, (details->>'checkedAt')::timestamptz AS checked_at, (details->>'expiresAt')::timestamptz AS expires_at
          FROM supplier_connection_events
          WHERE workspace_id=${access.id} AND connection_id=${stored.id}::uuid AND event='funding_recorded'
            AND details->>'credentialGeneration'=${String(stored.generation)}
        ), newest AS (SELECT max(checked_at) AS checked_at FROM observations)
        SELECT count(DISTINCT observation.setting) AS setting_count, min(observation.setting) AS setting,
          max(observation.checked_at) AS checked_at, min(observation.expires_at) AS expires_at
        FROM observations observation JOIN newest ON observation.checked_at=newest.checked_at
      `;
      const latest = observations[0];
      if (latest?.checked_at) accountAutoPayment = { status: latest.setting_count > 1n ? "conflicting" : latest.setting === "on" ? "on" : latest.setting === "off" ? "off" : "unverified", checkedAt: latest.checked_at, expiresAt: latest.expires_at };
    }
    const release = evaluateSupplierRelease({ workspaceId: access.id, shopId, ownerId: access.ownerId, configuration: current, account: accountView, fallback: responsible, at, healthTtlMs, credentialReadable: credentialReadable(stored), accountAutoPayment });
    try { await assertHandoverConnectionOpen(tx, access.id, stored?.id); }
    catch (error) {
      if (!(error instanceof WorkspaceAccessError) || error.status !== 409) throw error;
      release.eligible = false;
      release.holds.push({ code: "handover_closed", reason: "Workspace offboarding has paused supplier connections. Review the retained handover closure before any new submission.", href: `/workspaces/${access.id}/handovers` });
    }
    const events = await tx.supplierConnectionEvent.findMany({ where: { workspaceId: access.id, OR: [{ shopId }, { shopId: null }] }, select: { id: true, shopId: true, event: true, actorName: true, details: true, createdAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 });
    const publicEvents = events.map((record) => ({ ...record, details: record.event === "connect_started" ? { provider: "printshrimp", generation: (record.details as { generation?: number }).generation ?? null } : record.details }));
    return { access, shop: local, account: accountView, configuration: current, people: choices, release, events: publicEvents };
  }
  async function finish(actor: WorkspaceActor, workspaceId: string, shopId: string, claim: { id: string; generation: number; operationId: string }, result: ReturnType<typeof verification> | null, error: unknown) {
    return withOpenConnection(actor, workspaceId, async (tx, access) => {
      await shop(tx, workspaceId, shopId); const row = await account(tx, workspaceId), at = now();
      if (!row || row.id !== claim.id || row.generation !== claim.generation || row.operationId !== claim.operationId) return view(tx, access, shopId, at);
      if (!row.operationExpiresAt || row.operationExpiresAt <= at) {
        await tx.supplierAccountConnection.update({ where: { id: row.id }, data: { status: "pending", checkOutcome: "operation_expired", lastCheckAt: at, operationId: null, operationExpiresAt: null, updatedAt: at } });
        await event(tx, access, actor, null, row.id, "check_failed", { generation: row.generation, reason: "operation_expired" }, at);
        return view(tx, access, shopId, at);
      }
      if (result) {
        // An unsupported balance response cannot erase a known failure. Only an
        // explicit fresh supplier success can resolve that provider hold.
        const previousFunding = row.providerFunding as unknown as PrintShrimpVerification["funding"];
        const funding = previousFunding.status === "failed" && result.funding.status === "unverified" ? previousFunding : result.funding;
        await tx.supplierAccountConnection.update({ where: { id: row.id }, data: { status: "connected", permissions: json(result.permissions), capabilities: json(result.capabilities), providerFunding: json(funding), lastSuccessfulCheck: at, lastCheckAt: at, checkOutcome: "passed", operationId: null, operationExpiresAt: null, updatedAt: at } });
        await event(tx, access, actor, null, row.id, "check_passed", { generation: row.generation, permissions: json(result.permissions), fundingStatus: funding.status }, at);
      } else {
        const code = providerFailure(error);
        await tx.supplierAccountConnection.update({ where: { id: row.id }, data: { status: ["unauthorized", "forbidden", "credential_unusable"].includes(code) ? "reconnect_required" : "pending", lastCheckAt: at, checkOutcome: code, operationId: null, operationExpiresAt: null, updatedAt: at } });
        await event(tx, access, actor, null, row.id, "check_failed", { generation: row.generation, reason: code }, at);
      }
      return view(tx, access, shopId, at);
    });
  }
  function currentSettings(row: SupplierShopFulfilment | null, expectedVersion: unknown, fingerprint: string) {
    const expected = version(expectedVersion), current = configuration(row);
    if (row?.lastMutationHash === fingerprint && row.version === expected + 1) return { duplicate: true, current };
    if (expected !== current.version) throw new SupplierConnectionValidationError("expectedVersion", "These shop settings or confirmations changed. Refresh before saving.", 409);
    return { duplicate: false, current };
  }
  function checkedAt(value: unknown, at: Date) { const checked = time(value, "checkedAt"); if (checked > at || at.getTime() - checked.getTime() > SUPPLIER_FUNDING_MAX_LIFETIME_MS) throw new SupplierConnectionValidationError("checkedAt", "Record an external check performed within the last 24 hours, not a future time."); return checked; }
  return {
    get(actor: WorkspaceActor, workspaceId: string, shopId: string) { return withWorkspaceAccess(database, actor, workspaceId, "manage", (tx, access) => view(tx, access, shopId, now())); },
    options(actor: WorkspaceActor, workspaceId: string): Promise<SupplierConnectionOptions> { return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => ({ access, people: await people(tx, access), account: accountRecord(await account(tx, workspaceId), now()) })); },
    /** DB-only reuse under the caller's existing workspace lock. No supplier request. */
    releaseInTransaction(tx: Prisma.TransactionClient, access: WorkspaceAccess, shopId: string, at: Date): Promise<SupplierReleaseDecision> {
      if (access.role !== "owner") throw new WorkspaceAccessError(403, "Only the workspace owner can inspect fulfilment release conditions.");
      if (!Number.isFinite(at.getTime())) throw new SupplierConnectionValidationError("time", "Use a valid server time.");
      return view(tx, access, shopId, at).then((current) => current.release);
    },
    release(actor: WorkspaceActor, workspaceId: string, shopId: string) { return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => (await view(tx, access, shopId, now())).release); },
    async connect(actor: WorkspaceActor, workspaceId: string, shopId: string, value: unknown) {
      const input = fields(value, ["accountReference", "apiKey", "requestKey"]), accountReference = text(input.accountReference, "accountReference"), requestKey = uuid(input.requestKey, "requestKey"); assertPrintShrimpApiKey(input.apiKey);
      const apiKey = input.apiKey, fingerprint = hash({ accountReference, credentialDigest: createHash("sha256").update(apiKey).digest("hex") });
      const claim = await withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); const row = await account(tx, workspaceId), at = now();
        const receipt = await tx.supplierConnectionEvent.findFirst({ where: { workspaceId, event: "connect_started", details: { path: ["requestKey"], equals: requestKey } }, select: { connectionId: true, details: true } });
        if (receipt) {
          const previous = receipt.details as { requestFingerprint?: unknown; generation?: unknown };
          if (previous.requestFingerprint !== fingerprint) throw new SupplierConnectionValidationError("requestKey", "This connection request key belongs to different credential settings.", 409);
          if (!row || receipt.connectionId !== row.id || previous.generation !== row.generation || row.status === "disconnected") throw new SupplierConnectionValidationError("requestKey", "This credential request was superseded by a replacement or disconnect. Refresh before starting a new connection request.", 409);
          return { duplicate: true as const, result: await view(tx, access, shopId, at) };
        }
        if (row?.lastConnectRequestKey === requestKey) {
          if (row.lastConnectFingerprint !== fingerprint) throw new SupplierConnectionValidationError("requestKey", "This connection request key belongs to different credential settings.", 409);
          if (row.status === "disconnected") throw new SupplierConnectionValidationError("requestKey", "This credential request was superseded by a disconnect. Refresh before reconnecting.", 409);
          return { duplicate: true as const, result: await view(tx, access, shopId, at) };
        }
        if (row?.operationId && row.operationExpiresAt && row.operationExpiresAt > at) throw new SupplierConnectionValidationError("connection", "A supplier account check is already in progress. Wait for it to finish.", 409);
        const id = row?.id ?? randomUUID(), generation = row ? row.generation + 1 : 1, operationId = randomUUID();
        const encryptedCredential = crypto.encrypt(apiKey, context(workspaceId, id, generation));
        const data = { accountReference, encryptedCredential, generation, status: "pending", permissions: json([]), capabilities: Prisma.DbNull, providerFunding: row && (row.providerFunding as unknown as PrintShrimpVerification["funding"]).status === "failed" ? row.providerFunding as Prisma.InputJsonValue : json(unsupportedFunding), lastCheckAt: at, checkOutcome: "checking", operationId, operationExpiresAt: new Date(at.getTime() + operationLifetime), lastConnectRequestKey: requestKey, lastConnectFingerprint: fingerprint, updatedAt: at };
        if (row) await tx.supplierAccountConnection.update({ where: { id }, data }); else await tx.supplierAccountConnection.create({ data: { id, workspaceId, provider: providerName, ...data, createdAt: at } });
        await event(tx, access, actor, null, id, "connect_started", { generation, provider: providerName, requestKey, requestFingerprint: fingerprint }, at);
        return { duplicate: false as const, id, generation, operationId };
      });
      if (claim.duplicate) return claim.result;
      let result: ReturnType<typeof verification> | null = null, error: unknown = null;
      try { await connectionOpen(actor, workspaceId); result = verification(await provider.verify(apiKey)); } catch (failed) { error = failed; }
      return finish(actor, workspaceId, shopId, claim, result, error);
    },
    async check(actor: WorkspaceActor, workspaceId: string, shopId: string) {
      const claim = await withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); const row = await account(tx, workspaceId), at = now();
        if (!row?.encryptedCredential || row.status === "disconnected") throw new SupplierConnectionValidationError("connection", "Connect the workspace supplier account before checking it.", 409);
        if (row.operationId && row.operationExpiresAt && row.operationExpiresAt > at) throw new SupplierConnectionValidationError("connection", "A supplier account check is already in progress.", 409);
        const operationId = randomUUID();
        await tx.supplierAccountConnection.update({ where: { id: row.id }, data: { operationId, operationExpiresAt: new Date(at.getTime() + operationLifetime), lastCheckAt: at, checkOutcome: "checking", updatedAt: at } });
        await event(tx, access, actor, null, row.id, "check_started", { generation: row.generation }, at);
        return { id: row.id, generation: row.generation, operationId, encryptedCredential: row.encryptedCredential };
      });
      let result: ReturnType<typeof verification> | null = null, error: unknown = null;
      try { await connectionOpen(actor, workspaceId); const apiKey = crypto.decrypt(claim.encryptedCredential, context(workspaceId, claim.id, claim.generation)); assertPrintShrimpApiKey(apiKey); result = verification(await provider.verify(apiKey)); } catch (failed) { error = failed; }
      return finish(actor, workspaceId, shopId, claim, result, error);
    },
    disconnect(actor: WorkspaceActor, workspaceId: string, shopId: string) { return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
      await shop(tx, workspaceId, shopId); const row = await account(tx, workspaceId), at = now();
      if (row && row.status !== "disconnected") {
        await tx.supplierAccountConnection.update({ where: { id: row.id }, data: { encryptedCredential: null, generation: { increment: 1 }, status: "disconnected", permissions: json([]), operationId: null, operationExpiresAt: null, updatedAt: at } });
        await event(tx, access, actor, null, row.id, "disconnected", { generation: row.generation + 1 }, at);
      }
      return view(tx, access, shopId, at);
    }); },
    saveShop(actor: WorkspaceActor, workspaceId: string, shopId: string, value: unknown) {
      const input = fields(value, ["expectedVersion", "connectionId", "submissionOwner", "paymentOwner", "paymentMode", "fallbackOwnerId", "submissionRoute", "directForwarding"]), fingerprint = hash({ action: "save", ...input });
      return withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); const row = await tx.supplierShopFulfilment.findUnique({ where: { shopId } }), checked = currentSettings(row, input.expectedVersion, fingerprint), at = now();
        if (checked.duplicate) return view(tx, access, shopId, at);
        const connected = await account(tx, workspaceId), connectionId = input.connectionId === null ? null : uuid(input.connectionId, "connectionId");
        if (connectionId && connected?.id !== connectionId) throw new SupplierConnectionValidationError("connectionId", "Assign a supplier account in this same workspace.", 400);
        const choices = await people(tx, access), fallbackOwnerId = input.fallbackOwnerId === null || input.fallbackOwnerId === "" ? null : typeof input.fallbackOwnerId === "string" ? input.fallbackOwnerId : "";
        if (fallbackOwnerId !== null && !choices.some((person) => person.id === fallbackOwnerId)) throw new SupplierConnectionValidationError("fallbackOwnerId", "Choose the workspace owner or an active Operator as the manual fallback.");
        const data = { connectionId, submissionOwner: optionalText(input.submissionOwner, "submissionOwner"), paymentOwner: optionalText(input.paymentOwner, "paymentOwner"), paymentMode: choice(input.paymentMode, "paymentMode", ["unconfigured", "wallet", "manual"] as const), fallbackOwnerId, submissionRoute: choice(input.submissionRoute, "submissionRoute", ["unknown", "etsy_direct", "peppypress", "manual"] as const), directForwarding: choice(input.directForwarding, "directForwarding", ["unknown", "active", "inactive", "conflicting"] as const), version: checked.current.version + 1, settingsVersion: checked.current.settingsVersion + 1, lastMutationHash: fingerprint, updatedAt: at };
        if (row && (["connectionId", "submissionOwner", "paymentOwner", "paymentMode", "fallbackOwnerId", "submissionRoute", "directForwarding"] as const).every((field) => data[field] === row[field])) return view(tx, access, shopId, at);
        if (row) await tx.supplierShopFulfilment.update({ where: { shopId }, data }); else await tx.supplierShopFulfilment.create({ data: { shopId, workspaceId, ...data, createdAt: at } });
        await event(tx, access, actor, shopId, connectionId, "settings_saved", { version: data.version, settingsVersion: data.settingsVersion, submissionRoute: data.submissionRoute, directForwarding: data.directForwarding, paymentMode: data.paymentMode, fallbackOwnerId }, at);
        return view(tx, access, shopId, at);
      });
    },
    confirmRouting(actor: WorkspaceActor, workspaceId: string, shopId: string, value: unknown) {
      const input = fields(value, ["expectedVersion", "reference", "checkedAt"]), fingerprint = hash({ action: "confirm_routing", ...input });
      return withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); const row = await tx.supplierShopFulfilment.findUnique({ where: { shopId } }), checked = currentSettings(row, input.expectedVersion, fingerprint), at = now(); if (checked.duplicate) return view(tx, access, shopId, at);
        const linked = await account(tx, workspaceId); if (!row || !linked || row.connectionId !== linked.id) throw new SupplierConnectionValidationError("connectionId", "Save this shop's supplier assignment before confirming routing.", 409);
        if (row.submissionRoute === "unknown" || ["unknown", "conflicting"].includes(row.directForwarding)) throw new SupplierConnectionValidationError("routing", "Resolve the unknown or conflicting route externally, save the observed setting, then explicitly confirm it.");
        if (row.submissionRoute === "peppypress" && row.directForwarding !== "inactive") throw new SupplierConnectionValidationError("routing", "Disable direct Etsy forwarding externally before confirming DoodleFleet submission.");
        if (row.submissionRoute === "etsy_direct" && row.directForwarding !== "active") throw new SupplierConnectionValidationError("routing", "Confirm active direct Etsy forwarding before assigning it submission ownership.");
        const person = await getVerifiedWorkspaceActor(tx, actor), reference = text(input.reference, "reference", 2000), checkedTime = checkedAt(input.checkedAt, at);
        const proof: SupplierRoutingConfirmation = { actorId: person.id, actorName: safeName(person.name), confirmedAt: at.toISOString(), checkedAt: checkedTime.toISOString(), reference, settingsVersion: row.settingsVersion, credentialGeneration: linked.generation, submissionRoute: row.submissionRoute as SupplierShopConfiguration["submissionRoute"], directForwarding: row.directForwarding as SupplierShopConfiguration["directForwarding"] };
        await tx.supplierShopFulfilment.update({ where: { shopId }, data: { version: { increment: 1 }, routingConfirmation: json(proof), lastMutationHash: fingerprint, updatedAt: at } });
        await event(tx, access, actor, shopId, linked.id, "routing_confirmed", { version: row.version + 1, ...proof }, at);
        return view(tx, access, shopId, at);
      });
    },
    recordFunding(actor: WorkspaceActor, workspaceId: string, shopId: string, value: unknown) {
      const input = fields(value, ["expectedVersion", "status", "reference", "checkedAt", "expiresAt", "autoPayment"]), fingerprint = hash({ action: "record_funding", ...input });
      return withOpenConnection(actor, workspaceId, async (tx, access) => {
        await shop(tx, workspaceId, shopId); const row = await tx.supplierShopFulfilment.findUnique({ where: { shopId } }), checked = currentSettings(row, input.expectedVersion, fingerprint), at = now(); if (checked.duplicate) return view(tx, access, shopId, at);
        const linked = await account(tx, workspaceId); if (!row || !linked || row.connectionId !== linked.id || row.paymentMode === "unconfigured") throw new SupplierConnectionValidationError("paymentMode", "Save this shop's assigned supplier account and payment mode before recording funding.", 409);
        const status = choice(input.status, "status", ["confirmed", "failed"] as const), reference = text(input.reference, "reference", 2000), checkedTime = checkedAt(input.checkedAt, at), expiresAt = time(input.expiresAt, "expiresAt"), autoPayment = choice(input.autoPayment, "autoPayment", ["on", "off"] as const);
        if (expiresAt <= at || expiresAt.getTime() - at.getTime() > SUPPLIER_FUNDING_MAX_LIFETIME_MS || expiresAt.getTime() - checkedTime.getTime() > SUPPLIER_FUNDING_MAX_LIFETIME_MS) throw new SupplierConnectionValidationError("expiresAt", "Use an expiry after now and at most 24 hours after the external check.");
        if (status === "confirmed" && autoPayment !== (row.paymentMode === "wallet" ? "on" : "off")) throw new SupplierConnectionValidationError("autoPayment", row.paymentMode === "wallet" ? "Confirm supplier auto-payment is on for the selected wallet process." : "Confirm supplier auto-payment is off for the selected manual process.");
        const person = await getVerifiedWorkspaceActor(tx, actor);
        const proof: SupplierFundingResolution = { actorId: person.id, actorName: safeName(person.name), recordedAt: at.toISOString(), checkedAt: checkedTime.toISOString(), expiresAt: expiresAt.toISOString(), reference, settingsVersion: row.settingsVersion, credentialGeneration: linked.generation, paymentMode: row.paymentMode as SupplierShopConfiguration["paymentMode"], status, autoPayment, source: "merchant_external_confirmation" };
        await tx.supplierShopFulfilment.update({ where: { shopId }, data: { version: { increment: 1 }, fundingResolution: json(proof), lastMutationHash: fingerprint, updatedAt: at } });
        await event(tx, access, actor, shopId, linked.id, "funding_recorded", { version: row.version + 1, ...proof }, at);
        return view(tx, access, shopId, at);
      });
    },
  };
}
