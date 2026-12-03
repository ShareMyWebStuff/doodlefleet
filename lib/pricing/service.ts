import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { calcPricingLine, calculateBasket, checkLimits, type PricingBasketCalculation } from "@/lib/pricing/calculations";
import type { EtsyReceiptMoney } from "@/lib/etsy/receipt-provider";
import { normalizePricingInputs, pricingFields, pricingHash, pricingInteger, pricingText, pricingTime, pricingUuid, PricingValidationError, type PricingSnapshot, type PricingSource } from "@/lib/pricing/policy";
import { normalizeMarket, supplierCurrency } from "@/lib/suppliers/policy";
import { listApprovalApprovers, requestPricingApprovalInTransaction, supersedePricingApprovalsInTransaction } from "@/lib/workspaces/approvals";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
export type PricingRequestSummary = {
    id: string;
    status: string;
    decision: {
        actorName: string;
        at: Date;
        reason: string | null;
    } | null;
};
export type PricingRevisionRecord = {
    id: string;
    number: number;
    snapshot: PricingSnapshot;
    request: PricingRequestSummary | null;
    actor: {
        id: string;
        name: string;
    };
    createdAt: Date;
};
export type PricingVersionRecord = {
    id: string;
    number: number;
    revision: number;
    snapshot: PricingSnapshot;
    approvalRequestId: string;
    effectiveAt: Date;
    actor: {
        id: string;
        name: string;
    };
    exceptionReason: string | null;
    createdAt: Date;
};
export type PricingProfileRecord = {
    id: string;
    productId: string;
    variantId: string;
    sku: string;
    title: string;
    type: "physical" | "digital";
    status: string;
    market: string;
    currentRevision: number;
    createdAt: Date;
    updatedAt: Date;
};
export type PricingSaleRecord = {
    id: string;
    profileId: string;
    version: number;
    revision: number;
    purchaseAt: Date;
    quantity: number;
    createdAt: Date;
    snapshotHash: string;
    snapshot: {
        pricing: PricingSnapshot;
        versionId: string;
        version: number;
        quantity: number;
        calculation: ReturnType<typeof calcPricingLine>;
        effectiveAt: string;
        approvalRequestId: string;
        exceptionReason: string | null;
    };
};
export type PricingDetail = {
    access: WorkspaceAccess;
    profile: PricingProfileRecord;
    current: PricingRevisionRecord;
    revisions: PricingRevisionRecord[];
    versions: PricingVersionRecord[];
    effective: PricingVersionRecord | null;
    savedRevision?: PricingRevisionRecord;
    sales: PricingSaleRecord[];
    approvers: {
        id: string;
        name: string;
        role: "owner" | "reviewer";
    }[];
    permissions: {
        canEdit: boolean;
        canSnapshotSale: boolean;
    };
};
export type PricingOptions = {
    access: WorkspaceAccess;
    variants: {
        id: string;
        productId: string;
        productName: string;
        sku: string;
        type: "physical" | "digital";
        size: string | null;
        frame: string | null;
        finish: string | null;
        status: string;
    }[];
    approvers: {
        id: string;
        name: string;
        role: "owner" | "reviewer";
    }[];
};
export type PricingCostSource = {
    access: WorkspaceAccess;
    source: PricingSource;
    costs: {
        productionCostMinor: number | null;
        shippingCostMinor: number | null;
    };
};
const profileInclude = { variant: { include: { product: true } } } as const;
const revisionInclude = { request: { select: { id: true, status: true, decisionActorName: true, decisionAt: true, decisionReason: true } } } as const;
const versionInclude = { revision: { select: { number: true } } } as const;
const saleInclude = { version: { include: { revision: { select: { number: true } } } } } as const;
type StoredProfile = Prisma.PricingProfileGetPayload<{
    include: typeof profileInclude;
}>;
type StoredRevision = Prisma.PricingRevisionGetPayload<{
    include: typeof revisionInclude;
}>;
type StoredVersion = Prisma.PricingVersionGetPayload<{
    include: typeof versionInclude;
}>;
type StoredSale = Prisma.PricingSaleSnapshotGetPayload<{
    include: typeof saleInclude;
}>;
function json(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }
function profileRecord(row: StoredProfile): PricingProfileRecord { return { id: row.id, productId: row.productId, variantId: row.variantId, sku: row.variant.sku, title: row.variant.product.name, type: row.variant.product.type as "physical" | "digital", status: row.variant.status, market: row.market, currentRevision: row.currentRevision, createdAt: row.createdAt, updatedAt: row.updatedAt }; }
function revisionRecord(row: StoredRevision): PricingRevisionRecord {
    const snapshot = row.snapshot as unknown as PricingSnapshot;
    if (pricingHash(snapshot) !== row.snapshotHash || snapshot.profileId !== row.profileId || snapshot.revision !== row.number)
        throw new WorkspaceAccessError(503, "The retained pricing proposal failed its integrity check.");
    return { id: row.id, number: row.number, snapshot, request: row.request ? { id: row.request.id, status: row.request.status, decision: row.request.decisionAt && row.request.decisionActorName ? { actorName: row.request.decisionActorName, at: row.request.decisionAt, reason: row.request.decisionReason } : null } : null, actor: { id: row.actorId, name: row.actorName }, createdAt: row.createdAt };
}
function versionRecord(row: StoredVersion): PricingVersionRecord {
    if (pricingHash(row.snapshot) !== row.snapshotHash)
        throw new WorkspaceAccessError(503, "The approved pricing version failed its integrity check.");
    return { id: row.id, number: row.number, revision: row.revision.number, snapshot: row.snapshot as unknown as PricingSnapshot, approvalRequestId: row.approvalRequestId, effectiveAt: row.effectiveAt, actor: { id: row.actorId, name: row.actorName }, exceptionReason: row.exceptionReason, createdAt: row.createdAt };
}

/** Resolves the historical approval under the caller's workspace lock. The
 * receipt price is a unit price; it is never rounded or replaced by today's
 * supplier costs. A different sale proposal cannot borrow an old exception. */
export async function pricingForPurchaseInTransaction(tx: Prisma.TransactionClient, access: WorkspaceAccess, input: { variantId: string; market: string; purchaseAt: Date; price: EtsyReceiptMoney; quantity: number }): Promise<{ versionId: string | null; version: number | null; effectiveAt: Date | null; currency: string | null; actualMinor: number | null; approvedMinor: number | null; valid: boolean; message: string | null }> {
    const at = pricingTime(input.purchaseAt.toISOString(), "purchaseAt"), market = normalizeMarket(input.market);
    const productVariant = await tx.productVariant.findFirst({ where: { id: input.variantId, workspaceId: access.id }, select: { id: true } });
    if (!productVariant) throw new WorkspaceAccessError(404, "Variant not found in this workspace.");
    const profileRow = await tx.pricingProfile.findFirst({ where: { variantId: input.variantId, market, workspaceId: access.id }, select: { id: true } });
    const stored = profileRow ? await tx.pricingVersion.findFirst({ where: { profileId: profileRow.id, workspaceId: access.id, effectiveAt: { lte: at } }, include: versionInclude, orderBy: { effectiveAt: "desc" } }) : null;
    const version = stored ? versionRecord(stored) : null;
    let actualMinor: number | null = null;
    if (/^\d{1,19}$/u.test(input.price.amount) && Number.isSafeInteger(input.price.divisor) && input.price.divisor > 0) {
        const numerator = BigInt(input.price.amount) * 100n, divisor = BigInt(input.price.divisor), converted = numerator / divisor;
        if (numerator % divisor === 0n && converted <= 1_000_000_000n) actualMinor = Number(converted);
    }
    const values = version?.snapshot.inputs, approvedMinor = values?.itemPriceMinor !== null && values?.itemPriceMinor !== undefined && values.discountMinor !== null ? values.itemPriceMinor - values.discountMinor : null;
    const result = { versionId: version?.id ?? null, version: version?.number ?? null, effectiveAt: version?.effectiveAt ?? null, currency: values?.currency ?? null, actualMinor, approvedMinor };
    if (!version || !values) return { ...result, valid: false, message: "No approved price was effective for this SKU and market at purchase." };
    if (input.price.currency !== values.currency || actualMinor === null) return { ...result, valid: false, message: "The receipt currency or exact minor-unit price does not match the approved pricing currency." };
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 1) return { ...result, valid: false, message: "The purchased quantity needs review." };
    const calculation = calcPricingLine(values, { sku: version.snapshot.variant.sku, type: version.snapshot.variant.type });
    if (!calculation.complete || pricingHash(calculation) !== pricingHash(version.snapshot.calculation)) return { ...result, valid: false, message: "The approved price has incomplete or inconsistent retained cost assumptions." };
    if (actualMinor !== approvedMinor) return { ...result, valid: false, message: "The purchased unit price differs from the exact price approved for this purchase time. Review the price and any required exception." };
    const limits = checkLimits(values);
    if (!limits.complete || limits.breaches.length > 0 && !version.exceptionReason?.trim()) return { ...result, valid: false, message: "The purchased price requires an exact approved floor or discount exception." };
    return { ...result, valid: true, message: null };
}
function saleRecord(row: StoredSale): PricingSaleRecord {
    if (pricingHash(row.snapshot) !== row.snapshotHash)
        throw new WorkspaceAccessError(503, "The retained pricing sale snapshot failed its integrity check.");
    return { id: row.id, profileId: row.version.profileId, version: row.version.number, revision: row.version.revision.number, purchaseAt: row.purchaseAt, quantity: row.quantity, createdAt: row.createdAt, snapshotHash: row.snapshotHash, snapshot: row.snapshot as unknown as PricingSaleRecord["snapshot"] };
}
async function profile(tx: Prisma.TransactionClient, workspaceId: string, id: string) { const row = await tx.pricingProfile.findFirst({ where: { id: pricingUuid(id, "profileId"), workspaceId }, include: profileInclude }); if (!row)
    throw new WorkspaceAccessError(404, "Pricing profile not found in this workspace."); return row; }
async function variant(tx: Prisma.TransactionClient, workspaceId: string, id: string) { const row = await tx.productVariant.findFirst({ where: { id: pricingUuid(id, "variantId"), workspaceId }, include: { product: true } }); if (!row)
    throw new PricingValidationError("variantId", "Choose a variant in this workspace.", 404); return row; }
async function costSource(tx: Prisma.TransactionClient, workspaceId: string, variantId: string, market: string, currency: string, at: Date) {
    const row = await variant(tx, workspaceId, variantId);
    if (row.product.type === "digital")
        return { source: { kind: "digital", capturedAt: at.toISOString(), mappingId: null, optionId: null, supplierName: null, optionName: null, provenance: { kind: "digital_not_applicable" }, recordedCosts: { currency, productionCostMinor: 0, shippingCostMinor: 0 }, reference: "Digital product: physical production and shipping do not apply." } as PricingSource, costs: { productionCostMinor: 0, shippingCostMinor: 0 } };
    const mapping = await tx.supplierVariantMapping.findFirst({ where: { workspaceId, variantId, market }, include: { option: { include: { supplier: true } } }, orderBy: { number: "desc" } });
    const stored = mapping?.option.costs as {
        currency?: string;
        unitCostMinor?: number | null;
        shippingCostMinor?: number | null;
    } | undefined;
    const matches = stored?.currency === currency;
    return { source: { kind: "supplier", capturedAt: at.toISOString(), mappingId: mapping?.id ?? null, optionId: mapping?.optionId ?? null, supplierName: mapping?.option.supplier.name ?? null, optionName: mapping?.option.name ?? null, provenance: mapping ? { supplier: mapping.option.provenance, withdrawnAt: mapping.option.withdrawnAt?.toISOString() ?? null, terms: mapping.option.terms, reference: mapping.option.reference } : null, recordedCosts: { currency: stored?.currency ?? null, productionCostMinor: stored?.unitCostMinor ?? null, shippingCostMinor: stored?.shippingCostMinor ?? null }, reference: null } as PricingSource, costs: { productionCostMinor: matches ? stored?.unitCostMinor ?? null : null, shippingCostMinor: matches ? stored?.shippingCostMinor ?? null : null } };
}
async function snapshot(tx: Prisma.TransactionClient, workspaceId: string, row: {
    id: string;
    variantId: string;
    market: string;
}, number: number, input: Record<string, unknown>, at: Date): Promise<PricingSnapshot> {
    const current = await variant(tx, workspaceId, row.variantId);
    if (current.status === "archived")
        throw new PricingValidationError("variantId", "A retired variant retains old prices but cannot receive a new pricing proposal.", 409);
    const inputs = normalizePricingInputs(input.inputs), source = await costSource(tx, workspaceId, current.id, row.market, inputs.currency, at);
    const reference = typeof input.sourceReference === "string" && input.sourceReference.trim() ? pricingText(input.sourceReference, "sourceReference", 2000) : null;
    if (source.source.kind === "digital") {
        if (inputs.productionCostMinor !== 0)
            throw new PricingValidationError("productionCostMinor", "Record an explicit zero production cost for this digital product.");
        if (inputs.shippingCostMinor !== 0)
            throw new PricingValidationError("shippingCostMinor", "Record an explicit zero shipping cost for this digital product.");
    }
    else {
        if (input.costMode !== "supplier" && input.costMode !== "assumption")
            throw new PricingValidationError("costMode", "Choose captured supplier costs or a recorded operator assumption.");
        if (input.costMode === "supplier" && (inputs.productionCostMinor !== source.costs.productionCostMinor || inputs.shippingCostMinor !== source.costs.shippingCostMinor))
            throw new PricingValidationError("costMode", "These costs differ from the captured supplier record. Choose Operator assumption and explain the values, or refresh the recorded supplier costs.");
        source.source.kind = input.costMode;
        source.source.reference = reference;
    }
    const effectiveFrom = input.effectiveFrom === undefined || input.effectiveFrom === null || input.effectiveFrom === "" ? null : pricingTime(input.effectiveFrom, "effectiveFrom").toISOString();
    const exceptionRequestedReason = typeof input.exceptionRequestedReason === "string" && input.exceptionRequestedReason.trim() ? pricingText(input.exceptionRequestedReason, "exceptionRequestedReason", 4000) : null;
    return { profileId: row.id, revision: number, variant: { id: current.id, productId: current.productId, sku: current.sku, title: current.product.name, type: current.product.type as "physical" | "digital", size: current.size, frame: current.frame, finish: current.finish }, market: row.market, inputs, source: source.source, calculation: calcPricingLine(inputs, { sku: current.sku, type: current.product.type as "physical" | "digital" }), effectiveFrom, exceptionRequestedReason, assumptionReference: reference };
}
async function detail(tx: Prisma.TransactionClient, access: WorkspaceAccess, id: string, at: Date, savedId?: string): Promise<PricingDetail> {
    const row = await profile(tx, access.id, id), revisions = (await tx.pricingRevision.findMany({ where: { profileId: id, workspaceId: access.id }, include: revisionInclude, orderBy: { number: "desc" } })).map(revisionRecord), versions = (await tx.pricingVersion.findMany({ where: { profileId: id, workspaceId: access.id }, include: versionInclude, orderBy: { effectiveAt: "desc" } })).map(versionRecord);
    const current = revisions.find((revision) => revision.number === row.currentRevision);
    if (!current)
        throw new WorkspaceAccessError(503, "The current pricing revision is unavailable.");
    const sales = access.role === "owner" ? (await tx.pricingSaleSnapshot.findMany({ where: { workspaceId: access.id, version: { profileId: id } }, include: saleInclude, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 100 })).map(saleRecord) : [];
    return { access, profile: profileRecord(row), current, revisions, versions, effective: versions.find((version) => version.effectiveAt <= at) ?? null, ...(savedId ? { savedRevision: revisions.find((revision) => revision.id === savedId) } : {}), sales, approvers: await listApprovalApprovers(tx, access), permissions: { canEdit: true, canSnapshotSale: access.role === "owner" } };
}
const draftFields = ["inputs", "costMode", "sourceReference", "effectiveFrom", "exceptionRequestedReason"] as const;
export function createPricingService(configuration: {
    database: PrismaClient;
    now?: () => Date;
}) {
    const { database } = configuration;
    function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime()))
        throw new PricingValidationError("time", "A valid server timestamp is required."); return at; }
    return {
        async options(actor: WorkspaceActor, workspaceId: string, input: {
            variantId?: string;
        } = {}): Promise<PricingOptions> { return withWorkspaceAccess(database, actor, workspaceId, "pricing:read", async (tx, access) => { const rows = await tx.productVariant.findMany({ where: { workspaceId, status: { not: "archived" } }, include: { product: true }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 200 }); if (input.variantId && !rows.some((row) => row.id === input.variantId))
            rows.push(await variant(tx, workspaceId, input.variantId)); return { access, variants: rows.map((row) => ({ id: row.id, productId: row.productId, productName: row.product.name, sku: row.sku, type: row.product.type as "physical" | "digital", size: row.size, frame: row.frame, finish: row.finish, status: row.status })), approvers: await listApprovalApprovers(tx, access) }; }); },
        async costSource(actor: WorkspaceActor, workspaceId: string, input: {
            variantId: string;
            market: string;
            currency: string;
        }): Promise<PricingCostSource> { return withWorkspaceAccess(database, actor, workspaceId, "pricing:read", async (tx, access) => ({ access, ...await costSource(tx, workspaceId, input.variantId, normalizeMarket(input.market), supplierCurrency(input.currency), now()) })); },
        async findForVariantMarket(actor: WorkspaceActor, workspaceId: string, input: {
            variantId: string;
            market: string;
        }): Promise<{ access: WorkspaceAccess; profile: PricingProfileRecord | null }> {
            return withWorkspaceAccess(database, actor, workspaceId, "pricing:read", async (tx, access) => {
                const selected = await variant(tx, workspaceId, input.variantId);
                const market = normalizeMarket(input.market);
                const row = await tx.pricingProfile.findUnique({
                    where: { workspaceId_variantId_market: { workspaceId, variantId: selected.id, market } },
                    include: profileInclude,
                });
                return { access, profile: row ? profileRecord(row) : null };
            });
        },
        async list(actor: WorkspaceActor, workspaceId: string, input: {
            q?: string;
        } = {}) { return withWorkspaceAccess(database, actor, workspaceId, "pricing:read", async (tx, access) => { const where = { workspaceId, ...(input.q?.trim() ? { variant: { sku: { equals: input.q.trim().toUpperCase() } } } : {}) }; return { access, total: await tx.pricingProfile.count({ where }), records: (await tx.pricingProfile.findMany({ where, include: profileInclude, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100 })).map(profileRecord) }; }); },
        async basketOptions(actor: WorkspaceActor, workspaceId: string) { return withWorkspaceAccess(database, actor, workspaceId, "pricing:read", async (tx, access) => { const profiles = await tx.pricingProfile.findMany({ where: { workspaceId }, include: profileInclude, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100 }); const rows = []; for (const row of profiles) {
            const revision = await tx.pricingRevision.findUnique({ where: { profileId_number: { profileId: row.id, number: row.currentRevision } }, include: revisionInclude });
            if (revision)
                rows.push({ profile: profileRecord(row), current: revisionRecord(revision) });
        } return { access, profiles: rows }; }); },
        async get(actor: WorkspaceActor, workspaceId: string, id: string): Promise<PricingDetail> { return withWorkspaceAccess(database, actor, workspaceId, "pricing:read", (tx, access) => detail(tx, access, id, now())); },
        async create(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<PricingDetail> {
            const input = pricingFields(value, ["variantId", "market", "requestKey", ...draftFields]), variantId = pricingUuid(input.variantId, "variantId"), market = normalizeMarket(input.market), requestKey = pricingUuid(input.requestKey, "requestKey"), fingerprint = pricingHash({ ...input, variantId, market, requestKey: undefined });
            return withWorkspaceAccess(database, actor, workspaceId, "pricing:edit", async (tx, access) => {
                const prior = await tx.pricingProfile.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
                if (prior) {
                    if (prior.requestFingerprint !== fingerprint || prior.creatorId !== actor.id)
                        throw new PricingValidationError("requestKey", "This request key belongs to a different pricing profile.", 409);
                    return detail(tx, access, prior.id, now());
                }
                const existing = await tx.pricingProfile.findUnique({ where: { workspaceId_variantId_market: { workspaceId, variantId, market } } });
                if (existing)
                    return detail(tx, access, existing.id, now());
                const selected = await variant(tx, workspaceId, variantId), person = await getVerifiedWorkspaceActor(tx, actor), at = now(), id = randomUUID();
                const captured = await snapshot(tx, workspaceId, { id, variantId, market }, 1, input, at);
                await tx.pricingProfile.create({ data: { id, workspaceId, productId: selected.productId, variantId, market, requestKey, requestFingerprint: fingerprint, creatorId: person.id, creatorName: person.name, createdAt: at, updatedAt: at } });
                await tx.pricingRevision.create({ data: { profileId: id, workspaceId, number: 1, snapshot: json(captured), snapshotHash: pricingHash(captured), effectiveFrom: captured.effectiveFrom ? new Date(captured.effectiveFrom) : null, requestKey, requestFingerprint: fingerprint, actorId: person.id, actorName: person.name, createdAt: at } });
                return detail(tx, access, id, at);
            });
        },
        async save(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<PricingDetail> {
            const input = pricingFields(value, ["expectedRevision", "requestKey", ...draftFields]), expectedRevision = pricingInteger(input.expectedRevision, "expectedRevision"), requestKey = pricingUuid(input.requestKey, "requestKey"), fingerprint = pricingHash({ profileId: id, ...input, requestKey: undefined });
            return withWorkspaceAccess(database, actor, workspaceId, "pricing:edit", async (tx, access) => {
                const row = await profile(tx, workspaceId, id), prior = await tx.pricingRevision.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
                if (prior) {
                    if (prior.profileId !== id || prior.actorId !== actor.id || prior.requestFingerprint !== fingerprint)
                        throw new PricingValidationError("requestKey", "This request key belongs to another pricing revision.", 409);
                    return detail(tx, access, id, now(), prior.id);
                }
                if (row.currentRevision !== expectedRevision)
                    throw new PricingValidationError("expectedRevision", "This pricing proposal changed. Refresh before saving a new revision.", 409);
                const person = await getVerifiedWorkspaceActor(tx, actor), at = now(), captured = await snapshot(tx, workspaceId, row, expectedRevision + 1, input, at);
                await supersedePricingApprovalsInTransaction(tx, access, actor, id, captured.revision, at);
                const revision = await tx.pricingRevision.create({ data: { profileId: id, workspaceId, number: captured.revision, snapshot: json(captured), snapshotHash: pricingHash(captured), effectiveFrom: captured.effectiveFrom ? new Date(captured.effectiveFrom) : null, requestKey, requestFingerprint: fingerprint, actorId: person.id, actorName: person.name, createdAt: at } });
                await tx.pricingProfile.update({ where: { id }, data: { currentRevision: captured.revision, updatedAt: at } });
                return detail(tx, access, id, at, revision.id);
            });
        },
        async requestApproval(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown) { const input = pricingFields(value, ["revision", "approverId", "dueDate", "changeSummary"]); return withWorkspaceAccess(database, actor, workspaceId, "pricing:edit", async (tx, access) => { const row = await profile(tx, workspaceId, id), number = pricingInteger(input.revision, "revision"); if (number !== row.currentRevision || row.variant.status === "archived")
            throw new PricingValidationError("revision", "Request review of the current non-retired pricing revision.", 409); const stored = await tx.pricingRevision.findUniqueOrThrow({ where: { profileId_number: { profileId: id, number } }, include: revisionInclude }); return requestPricingApprovalInTransaction(tx, access, actor, { revisionId: stored.id, snapshot: revisionRecord(stored).snapshot, approverId: input.approverId, dueDate: input.dueDate, changeSummary: input.changeSummary }, now()); }); },
        async effectiveForPurchase(actor: WorkspaceActor, workspaceId: string, id: string, input: {
            purchaseAt: string;
        }) { return withWorkspaceAccess(database, actor, workspaceId, "pricing:sales", async (tx, access) => { await profile(tx, workspaceId, id); const at = pricingTime(input.purchaseAt, "purchaseAt"), row = await tx.pricingVersion.findFirst({ where: { profileId: id, workspaceId, effectiveAt: { lte: at } }, include: versionInclude, orderBy: { effectiveAt: "desc" } }); return { access, profileId: id, purchaseAt: at, version: row ? versionRecord(row) : null }; }); },
        async recordSaleSnapshot(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<PricingSaleRecord> {
            const input = pricingFields(value, ["purchaseAt", "quantity", "version", "requestKey"]), purchaseAt = pricingTime(input.purchaseAt, "purchaseAt"), quantity = pricingInteger(input.quantity, "quantity", 1, 999), requestKey = pricingUuid(input.requestKey, "requestKey"), expectedVersion = input.version === undefined ? null : pricingInteger(input.version, "version"), fingerprint = pricingHash({ profileId: id, purchaseAt: purchaseAt.toISOString(), quantity, expectedVersion });
            return withWorkspaceAccess(database, actor, workspaceId, "pricing:sales", async (tx) => { const prior = await tx.pricingSaleSnapshot.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, include: saleInclude }); if (prior) {
                if (prior.requestFingerprint !== fingerprint || prior.actorId !== actor.id || prior.version.profileId !== id)
                    throw new PricingValidationError("requestKey", "This request key belongs to another sale quote snapshot.", 409);
                return saleRecord(prior);
            } await profile(tx, workspaceId, id); const at = now(); if (purchaseAt > at)
                throw new PricingValidationError("purchaseAt", "A recorded sale quote cannot have a future purchase timestamp."); const row = await tx.pricingVersion.findFirst({ where: { profileId: id, workspaceId, effectiveAt: { lte: purchaseAt } }, include: versionInclude, orderBy: { effectiveAt: "desc" } }); if (!row)
                throw new PricingValidationError("purchaseAt", "No approved price was effective at that purchase time.", 409); if (expectedVersion !== null && row.number !== expectedVersion)
                throw new PricingValidationError("version", `Approved price version ${row.number} was effective at this purchase time.`, 409); const version = versionRecord(row), person = await getVerifiedWorkspaceActor(tx, actor); const captured: PricingSaleRecord["snapshot"] = { pricing: version.snapshot, versionId: version.id, version: version.number, quantity, calculation: calcPricingLine(version.snapshot.inputs, { sku: version.snapshot.variant.sku, type: version.snapshot.variant.type, quantity }), effectiveAt: version.effectiveAt.toISOString(), approvalRequestId: version.approvalRequestId, exceptionReason: version.exceptionReason }; return saleRecord(await tx.pricingSaleSnapshot.create({ data: { workspaceId, versionId: version.id, requestKey, requestFingerprint: fingerprint, purchaseAt, quantity, snapshot: json(captured), snapshotHash: pricingHash(captured), actorId: person.id, actorName: person.name, createdAt: at }, include: saleInclude })); });
        },
        async getSaleSnapshot(actor: WorkspaceActor, workspaceId: string, id: string): Promise<PricingSaleRecord> { return withWorkspaceAccess(database, actor, workspaceId, "pricing:sales", async (tx) => { const row = await tx.pricingSaleSnapshot.findFirst({ where: { id: pricingUuid(id, "saleId"), workspaceId }, include: saleInclude }); if (!row)
            throw new WorkspaceAccessError(404, "Sale pricing snapshot not found in this workspace."); return saleRecord(row); }); },
        async getVersion(actor: WorkspaceActor, workspaceId: string, id: string, number: number): Promise<PricingVersionRecord> { return withWorkspaceAccess(database, actor, workspaceId, "pricing:read", async (tx) => { await profile(tx, workspaceId, id); const row = await tx.pricingVersion.findFirst({ where: { profileId: id, workspaceId, number: pricingInteger(number, "version") }, include: versionInclude }); if (!row)
            throw new WorkspaceAccessError(404, "Approved price version not found in this workspace."); return versionRecord(row); }); },
        async basket(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<{
            access: WorkspaceAccess;
            calculation: PricingBasketCalculation;
        }> {
            const input = pricingFields(value, ["currency", "buyerDeliveryMinor", "paymentFixedMinor", "lines"]);
            if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 50)
                throw new PricingValidationError("lines", "Choose between 1 and 50 stored pricing revisions.");
            return withWorkspaceAccess(database, actor, workspaceId, "pricing:read", async (tx, access) => {
                const lines = [];
                let market: string | null = null;
                for (const [index, raw] of (input.lines as unknown[]).entries()) {
                    const line = pricingFields(raw, ["profileId", "revision", "quantity", "shippingGroupKey"]), profileId = pricingUuid(line.profileId, "profileId"), revision = pricingInteger(line.revision, "revision");
                    const selected = await tx.pricingRevision.findFirst({ where: { profileId, workspaceId, number: revision }, include: revisionInclude });
                    if (!selected)
                        throw new PricingValidationError(`lines.${index}.revision`, "Choose a saved pricing revision in this workspace.", 404);
                    const captured = revisionRecord(selected).snapshot;
                    if (market !== null && captured.market !== market)
                        throw new PricingValidationError("lines", "One customer basket must use pricing for one destination market. Choose revisions for the same market.");
                    market = captured.market;
                    lines.push({ id: `line-${index + 1}`, sku: captured.variant.sku, type: captured.variant.type, quantity: pricingInteger(line.quantity, "quantity", 1, 999), pricing: captured.inputs, shippingGroupKey: line.shippingGroupKey === undefined || line.shippingGroupKey === null || line.shippingGroupKey === "" ? null : pricingText(line.shippingGroupKey, "shippingGroupKey") });
                }
                return { access, calculation: calculateBasket({ currency: supplierCurrency(input.currency), buyerDeliveryMinor: input.buyerDeliveryMinor === null ? null : pricingInteger(input.buyerDeliveryMinor, "buyerDeliveryMinor", 0, 1000000000), paymentFixedMinor: input.paymentFixedMinor === null ? null : pricingInteger(input.paymentFixedMinor, "paymentFixedMinor", 0, 1000000000), lines }) };
            });
        },
    };
}
