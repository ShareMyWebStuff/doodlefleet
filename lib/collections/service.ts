import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { normalizeSku } from "@/lib/products/policy";
import { productLifecyclesInTransaction } from "@/lib/products/lifecycle";
import { normalizeMarket } from "@/lib/suppliers/policy";
import { productionEligibilityInTransaction } from "@/lib/suppliers/service";
import { collectionComponents, collectionFields, collectionHash, collectionInteger, collectionPurchaseAt, collectionSku, collectionText, collectionUuid, CollectionValidationError } from "@/lib/collections/policy";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
export type SetArtwork = {
    id: string;
    title: string;
    versionId: string;
    number: number;
    width: number;
    height: number;
    contentType: string;
    sha256: string;
};
export type SetComponentRecord = {
    position: number;
    variantId: string;
    productId: string;
    productName: string;
    sku: string;
    title: string;
    type: "physical" | "digital";
    size: string | null;
    frame: string | null;
    finish: string | null;
    quantity: number;
    artwork: SetArtwork;
};
export type SetVersionRecord = {
    id: string;
    number: number;
    name: string;
    sku: string;
    components: SetComponentRecord[];
    manifestHash: string;
    effectiveAt: Date;
    actor: {
        id: string;
        name: string;
    };
};
export type SetRecord = {
    id: string;
    name: string;
    sku: string;
    status: "draft" | "active" | "archived";
    currentVersion: number;
    createdAt: Date;
    updatedAt: Date;
    retiredAt: Date | null;
};
export type SetDetail = {
    access: WorkspaceAccess;
    set: SetRecord;
    current: SetVersionRecord;
    versions: SetVersionRecord[];
    savedVersion?: SetVersionRecord;
    purchases: SetPurchaseRecord[];
    permissions: {
        canEdit: boolean;
        canPurchase: boolean;
        blockedReason?: string | null;
    };
};
export type CollectionRecord = {
    id: string;
    name: string;
    revision: number;
    productCount: number;
    createdAt: Date;
    updatedAt: Date;
};
export type CollectionDetail = {
    access: WorkspaceAccess;
    collection: CollectionRecord & {
        products: {
            id: string;
            name: string;
            type: "physical" | "digital";
        }[];
    };
    products: {
        id: string;
        name: string;
        type: "physical" | "digital";
    }[];
    permissions: {
        canEdit: boolean;
    };
};
export type CollectionOptions = {
    access: WorkspaceAccess;
    products: {
        id: string;
        name: string;
        type: "physical" | "digital";
    }[];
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
        artwork: SetArtwork;
    }[];
    shops: {
        id: string;
        name: string;
    }[];
    orders: {
        id: string;
        reference: string;
        shopId: string;
    }[];
};
export type SetEligibility = {
    access: WorkspaceAccess;
    setId: string;
    version: number;
    market: string;
    productionReady: boolean;
    blockers: {
        code: string;
        message: string;
        href: string;
        variantId: string | null;
        sku: string | null;
    }[];
    components: {
        variantId: string;
        sku: string;
        quantity: number;
        productionReady: boolean;
    }[];
};
export type SetPurchaseRecord = {
    id: string;
    orderId: string;
    externalLineRef: string;
    setId: string;
    version: number;
    market: string;
    quantity: number;
    purchaseAt: Date;
    createdAt: Date;
    snapshot: {
        setId: string;
        version: number;
        name: string;
        sku: string;
        components: (SetComponentRecord & {
            totalQuantity: number;
        })[];
        quantity: number;
        market: string;
    };
    snapshotHash: string;
};
const versionInclude = { components: { orderBy: { position: "asc" as const } } } as const;
type StoredVersion = Prisma.ProductSetVersionGetPayload<{
    include: typeof versionInclude;
}>;
type StoredSet = Prisma.ProductSetGetPayload<Record<string, never>>;
function json(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }
function setRecord(row: StoredSet): SetRecord { return { id: row.id, name: row.name, sku: row.sku, status: row.status as SetRecord["status"], currentVersion: row.currentVersion, createdAt: row.createdAt, updatedAt: row.updatedAt, retiredAt: row.retiredAt }; }
function versionRecord(row: StoredVersion): SetVersionRecord {
    const manifest = row.manifest as unknown as {
        name: string;
        sku: string;
        components: SetComponentRecord[];
    };
    if (collectionHash(manifest) !== row.manifestHash || manifest.name !== row.name || manifest.sku !== row.sku || manifest.components.length !== row.components.length || row.components.some((component, index) => collectionHash(component.snapshot) !== collectionHash(manifest.components[index])))
        throw new WorkspaceAccessError(503, "The retained set version failed its integrity check.");
    return { id: row.id, number: row.number, name: row.name, sku: row.sku, components: manifest.components, manifestHash: row.manifestHash, effectiveAt: row.effectiveAt, actor: { id: row.actorId, name: row.actorName } };
}
async function findSet(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const row = await tx.productSet.findFirst({ where: { id: collectionUuid(id, "setId"), workspaceId } });
    if (!row)
        throw new WorkspaceAccessError(404, "Set not found in this workspace.");
    return row;
}
async function getSetDetail(tx: Prisma.TransactionClient, access: WorkspaceAccess, id: string, savedVersionId?: string): Promise<SetDetail> {
    const row = await findSet(tx, access.id, id);
    const versions = (await tx.productSetVersion.findMany({ where: { setId: id, workspaceId: access.id }, include: versionInclude, orderBy: { number: "desc" } })).map(versionRecord);
    const current = versions.find((version) => version.number === row.currentVersion);
    if (!current)
        throw new WorkspaceAccessError(503, "The current set version is unavailable.");
    const lifecycles = await productLifecyclesInTransaction(tx, access.id, [...new Set(current.components.map((component) => component.productId))]);
    const retiredProduct = current.components.some((component) => { const state = lifecycles.get(component.productId); return state?.status === "archived" || Boolean(state?.retiredAt); });
    const retiredVariant = await tx.productVariant.count({ where: { workspaceId: access.id, id: { in: current.components.map((component) => component.variantId) }, status: "archived" } }) > 0;
    const blockedReason = row.status === "archived" ? "This set is retired. Its saved versions and purchases remain available." : retiredProduct || retiredVariant ? "A saved component is retired. Replace its SKU in a new set version before recording another sale or release. Existing purchases remain available." : null;
    const purchases = access.role === "owner" ? (await tx.orderLine.findMany({ where: { workspaceId: access.id, setId: id }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 100, include: { setVersion: { select: { number: true } } } })).map(purchaseRecord) : [];
    return { access, set: setRecord(row), current, versions, purchases, ...(savedVersionId ? { savedVersion: versions.find((version) => version.id === savedVersionId) } : {}), permissions: { canEdit: true, canPurchase: access.role === "owner" && !blockedReason, blockedReason } };
}
async function assertActiveComponents(tx: Prisma.TransactionClient, workspaceId: string, components: SetComponentRecord[]) {
    const lifecycles = await productLifecyclesInTransaction(tx, workspaceId, [...new Set(components.map((component) => component.productId))]);
    const variants = await tx.productVariant.findMany({ where: { workspaceId, id: { in: components.map((component) => component.variantId) } }, select: { id: true, status: true } });
    for (const [position, component] of components.entries()) {
        const lifecycle = lifecycles.get(component.productId);
        if (lifecycle?.status === "archived" || lifecycle?.retiredAt)
            throw new CollectionValidationError(`components.${position}.variantId`, `${component.sku}: a retired product cannot be added to a new set version. Its saved sets and purchase history remain available.`, 409);
        if (variants.find((variant) => variant.id === component.variantId)?.status === "archived")
            throw new CollectionValidationError(`components.${position}.variantId`, `${component.sku}: a retired variant cannot be added to a new set version.`, 409);
    }
}
async function preview(tx: Prisma.TransactionClient, workspaceId: string, value: unknown, allowRetired = false) {
    const inputs = collectionComponents(value);
    const components: SetComponentRecord[] = [];
    for (const [position, input] of inputs.entries()) {
        const variant = await tx.productVariant.findFirst({ where: { id: input.variantId, workspaceId }, include: { product: true } });
        if (!variant)
            throw new CollectionValidationError(`components.${position}.variantId`, "Choose a variant in this workspace.");
        const artwork = await tx.artworkVersion.findFirst({ where: { ...(input.artworkVersionId ? { id: input.artworkVersionId } : {}), artworkId: variant.product.sourceArtworkId, workspaceId }, include: { artwork: { select: { title: true } } }, orderBy: { number: "desc" } });
        if (!artwork)
            throw new CollectionValidationError(`components.${position}.artworkVersionId`, "Choose a completed version of this product's source artwork.");
        components.push({ position, variantId: variant.id, productId: variant.productId, productName: variant.product.name, sku: variant.sku, title: variant.product.name, type: variant.product.type as "physical" | "digital", size: variant.size, frame: variant.frame, finish: variant.finish, quantity: input.quantity, artwork: { id: artwork.artworkId, title: artwork.artwork.title, versionId: artwork.id, number: artwork.number, width: artwork.width, height: artwork.height, contentType: artwork.contentType, sha256: artwork.sha256 } });
    }
    if (!allowRetired) await assertActiveComponents(tx, workspaceId, components);
    return { components, previewHash: collectionHash(components) };
}
async function saveVersion(tx: Prisma.TransactionClient, access: WorkspaceAccess, row: StoredSet, input: {
    name: string;
    components: SetComponentRecord[];
    requestKey: string;
    fingerprint: string;
    at: Date;
}, actor: {
    id: string;
    name: string;
}) {
    const manifest = { name: input.name, sku: row.sku, components: input.components };
    const previous = await tx.productSetVersion.findFirst({ where: { setId: row.id }, orderBy: { number: "desc" }, select: { effectiveAt: true } });
    const effectiveAt = previous && previous.effectiveAt > input.at ? previous.effectiveAt : input.at;
    const version = await tx.productSetVersion.create({ data: { setId: row.id, workspaceId: access.id, number: previous ? row.currentVersion + 1 : 1, name: input.name, sku: row.sku, manifest: json(manifest), manifestHash: collectionHash(manifest), requestKey: input.requestKey, requestFingerprint: input.fingerprint, actorId: actor.id, actorName: actor.name, effectiveAt } });
    for (const component of input.components)
        await tx.productSetComponent.create({ data: { setVersionId: version.id, setId: row.id, workspaceId: access.id, position: component.position, productId: component.productId, variantId: component.variantId, artworkId: component.artwork.id, artworkVersionId: component.artwork.versionId, quantity: component.quantity, snapshot: json(component) } });
    await tx.productSet.update({ where: { id: row.id }, data: { name: input.name, currentVersion: version.number, updatedAt: input.at, ...(row.status === "active" ? { status: "draft" } : {}) } });
    return version.id;
}
async function collectionDetail(tx: Prisma.TransactionClient, access: WorkspaceAccess, id: string): Promise<CollectionDetail> {
    const row = await tx.collection.findFirst({ where: { id: collectionUuid(id, "collectionId"), workspaceId: access.id }, include: { products: { include: { product: true }, orderBy: { position: "asc" } } } });
    if (!row)
        throw new WorkspaceAccessError(404, "Collection not found in this workspace.");
    const products = row.products.map(({ product }) => ({ id: product.id, name: product.name, type: product.type as "physical" | "digital" }));
    return { access, collection: { id: row.id, name: row.name, revision: row.revision, productCount: row.products.length, createdAt: row.createdAt, updatedAt: row.updatedAt, products }, products, permissions: { canEdit: true } };
}
async function memberIds(tx: Prisma.TransactionClient, workspaceId: string, value: unknown) {
    if (!Array.isArray(value) || value.length > 200)
        throw new CollectionValidationError("productIds", "Choose up to 200 products for a collection.");
    const ids = value.map((id) => collectionUuid(id, "productIds"));
    if (new Set(ids).size !== ids.length)
        throw new CollectionValidationError("productIds", "Choose each product once.");
    if (await tx.product.count({ where: { id: { in: ids }, workspaceId } }) !== ids.length)
        throw new CollectionValidationError("productIds", "Choose only products in this workspace.");
    return ids;
}
async function eligible(tx: Prisma.TransactionClient, access: WorkspaceAccess, setId: string, number: number, marketValue: string): Promise<SetEligibility> {
    const row = await findSet(tx, access.id, setId);
    const stored = await tx.productSetVersion.findFirst({ where: { setId, workspaceId: access.id, number }, include: versionInclude });
    if (!stored)
        throw new WorkspaceAccessError(404, "Set version not found in this workspace.");
    const version = versionRecord(stored), market = normalizeMarket(marketValue);
    const result: SetEligibility = { access, setId, version: number, market, productionReady: true, blockers: [], components: [] };
    if (row.status === "archived")
        result.blockers.push({ code: "retired_set", message: "This set is retired and cannot be released or sold again.", href: `/workspaces/${access.id}/collections/sets/${setId}`, variantId: null, sku: null });
    const lifecycles = await productLifecyclesInTransaction(tx, access.id, [...new Set(version.components.map((component) => component.productId))]);
    for (const component of version.components) {
        const current = await tx.productVariant.findFirst({ where: { id: component.variantId, productId: component.productId, workspaceId: access.id }, include: { product: true } });
        const start = result.blockers.length;
        if (!current)
            result.blockers.push({ code: "missing_component", message: `${component.sku}: the component variant no longer exists.`, href: `/workspaces/${access.id}/collections/sets/${setId}`, variantId: component.variantId, sku: component.sku });
        else {
            const lifecycle = lifecycles.get(component.productId);
            if (lifecycle?.status === "archived" || lifecycle?.retiredAt)
                result.blockers.push({ code: "retired_product", message: `${component.sku}: the product is retired and cannot be released or sold again.`, href: `/workspaces/${access.id}/products/${component.productId}`, variantId: component.variantId, sku: component.sku });
            const checked = await productionEligibilityInTransaction(tx, access, current.productId, current.id, { market });
            for (const blocker of checked.blockers)
                result.blockers.push({ ...blocker, message: `${component.sku}: ${blocker.message}`, variantId: component.variantId, sku: component.sku });
            if (!checked.digital && checked.mapping) {
                const approved = await tx.printApproval.findFirst({ where: { id: checked.mapping.printApprovalId, workspaceId: access.id }, select: { revision: { select: { inputVersionId: true } } } });
                if (approved?.revision.inputVersionId !== component.artwork.versionId)
                    result.blockers.push({ code: "artwork_version_mismatch", message: `${component.sku}: the mapped approved print uses a different artwork version from this saved set. Select the matching print or save a new set version.`, href: `/workspaces/${access.id}/products/${component.productId}/variants/${component.variantId}?market=${market}`, variantId: component.variantId, sku: component.sku });
            }
        }
        result.components.push({ variantId: component.variantId, sku: component.sku, quantity: component.quantity, productionReady: result.blockers.length === start });
    }
    result.productionReady = result.blockers.length === 0;
    return result;
}
function conflict(error: unknown): never {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002")
        throw new CollectionValidationError("sku", "This SKU or request key is already reserved in the workspace, including retired singles and sets.", 409);
    throw error;
}
function purchaseRecord(row: Prisma.OrderLineGetPayload<{
    include: {
        setVersion: {
            select: {
                number: true;
            };
        };
    };
}>): SetPurchaseRecord {
    const snapshot = row.snapshot as unknown as SetPurchaseRecord["snapshot"];
    if (collectionHash(snapshot) !== row.snapshotHash || snapshot.setId !== row.setId || snapshot.version !== row.setVersion.number || snapshot.quantity !== row.quantity || snapshot.market !== row.market || snapshot.components.some((component) => component.totalQuantity !== component.quantity * row.quantity))
        throw new WorkspaceAccessError(503, "The retained order-line snapshot failed its integrity check.");
    return { id: row.id, orderId: row.orderId, externalLineRef: row.externalLineRef, setId: row.setId, version: row.setVersion.number, market: row.market, quantity: row.quantity, purchaseAt: row.purchaseAt, createdAt: row.createdAt, snapshot, snapshotHash: row.snapshotHash };
}
async function recordPurchaseInTransaction(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, setId: string, input: {
    version: number;
    market: string;
    quantity: number;
    requestKey: string;
    orderId: string;
    externalLineRef: string;
    purchaseAt: Date;
    fingerprint: string;
}, at: Date) {
    const prior = await tx.orderLine.findFirst({ where: { workspaceId: access.id, OR: [{ requestKey: input.requestKey }, { orderId: input.orderId, externalLineRef: input.externalLineRef }] }, include: { setVersion: { select: { number: true } } } });
    if (prior) {
        if (prior.actorId !== actor.id || prior.requestFingerprint !== input.fingerprint || prior.setId !== setId)
            throw new CollectionValidationError("requestKey", "This order line or request key already identifies a different purchase.", 409);
        return purchaseRecord(prior);
    }
    const order = await tx.order.findFirst({ where: { id: input.orderId, workspaceId: access.id } });
    if (!order)
        throw new CollectionValidationError("orderId", "Choose an order in this workspace.", 404);
    if (input.purchaseAt > at)
        throw new CollectionValidationError("purchaseAt", "A purchase timestamp cannot be in the future.");
    const selected = await tx.productSetVersion.findFirst({ where: { setId, workspaceId: access.id, effectiveAt: { lte: input.purchaseAt } }, include: versionInclude, orderBy: [{ effectiveAt: "desc" }, { number: "desc" }] });
    if (!selected)
        throw new CollectionValidationError("purchaseAt", "No saved set version was effective at that purchase time.", 409);
    if (selected.number !== input.version)
        throw new CollectionValidationError("version", `Version ${selected.number} was effective at this purchase time. Confirm that exact version before recording the line.`, 409);
    const checked = await eligible(tx, access, setId, input.version, input.market);
    if (!checked.productionReady)
        throw new CollectionValidationError("eligibility", checked.blockers.map((blocker) => blocker.message).join(" "), 409);
    const version = versionRecord(selected);
    const snapshot: SetPurchaseRecord["snapshot"] = { setId, version: input.version, name: version.name, sku: version.sku, quantity: input.quantity, market: checked.market, components: version.components.map((component) => ({ ...component, totalQuantity: collectionInteger(component.quantity * input.quantity, "totalQuantity", 1, 1000000) })) };
    const person = await getVerifiedWorkspaceActor(tx, actor);
    return purchaseRecord(await tx.orderLine.create({ data: { orderId: input.orderId, workspaceId: access.id, externalLineRef: input.externalLineRef, requestKey: input.requestKey, requestFingerprint: input.fingerprint, setId, setVersionId: selected.id, quantity: input.quantity, market: checked.market, purchaseAt: input.purchaseAt, snapshot: json(snapshot), snapshotHash: collectionHash(snapshot), actorId: person.id, actorName: person.name, createdAt: at }, include: { setVersion: { select: { number: true } } } }));
}
export function createCollectionService(configuration: {
    database: PrismaClient;
    now?: () => Date;
}) {
    const { database } = configuration;
    function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime()))
        throw new CollectionValidationError("time", "A valid server timestamp is required."); return at; }
    return {
        async options(actor: WorkspaceActor, workspaceId: string, input: {
            setId?: string;
            collectionId?: string;
        } = {}): Promise<CollectionOptions> {
            return withWorkspaceAccess(database, actor, workspaceId, "collections:read", async (tx, access) => {
                const products = await tx.product.findMany({ where: { workspaceId }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 200 });
                const variants = await tx.productVariant.findMany({ where: { workspaceId, status: { not: "archived" } }, include: { product: { include: { sourceArtwork: { include: { versions: { orderBy: { number: "desc" }, take: 1 } } } } } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 200 });
                const selectedProductIds: string[] = [];
                const savedVariantIds = new Set<string>();
                if (input.collectionId) {
                    const collection = await collectionDetail(tx, access, input.collectionId);
                    selectedProductIds.push(...collection.products.map((product) => product.id));
                    const collectionVariants = await tx.productVariant.findMany({
                        where: { workspaceId, productId: { in: selectedProductIds }, status: { not: "archived" } },
                        include: { product: { include: { sourceArtwork: { include: { versions: { orderBy: { number: "desc" }, take: 1 } } } } } },
                        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
                    });
                    for (const variant of collectionVariants) {
                        if (!variants.some((candidate) => candidate.id === variant.id))
                            variants.push(variant);
                    }
                }
                if (input.setId) {
                    const set = await getSetDetail(tx, access, input.setId);
                    for (const component of set.current.components) savedVariantIds.add(component.variantId);
                    const selectedVariants = await tx.productVariant.findMany({ where: { workspaceId, id: { in: set.current.components.map((component) => component.variantId) } }, include: { product: { include: { sourceArtwork: { include: { versions: { orderBy: { number: "desc" }, take: 1 } } } } } } });
                    for (const variant of selectedVariants) {
                        if (!variants.some((candidate) => candidate.id === variant.id))
                            variants.push(variant);
                        selectedProductIds.push(variant.productId);
                    }
                }
                const missingProducts = selectedProductIds.filter((id) => !products.some((product) => product.id === id));
                if (missingProducts.length)
                    products.push(...await tx.product.findMany({ where: { workspaceId, id: { in: missingProducts } } }));
                const lifecycles = await productLifecyclesInTransaction(tx, workspaceId, [...new Set([...products.map((product) => product.id), ...variants.map((variant) => variant.productId)])]);
                const retired = (id: string) => { const state = lifecycles.get(id); return state?.status === "archived" || Boolean(state?.retiredAt); };
                for (let index = variants.length - 1; index >= 0; index--) {
                    if (!retired(variants[index].productId)) continue;
                    if (savedVariantIds.has(variants[index].id)) variants[index].status = "archived";
                    else variants.splice(index, 1);
                }
                for (let index = products.length - 1; index >= 0; index--) if (retired(products[index].id) && !selectedProductIds.includes(products[index].id)) products.splice(index, 1);
                return { access, products: products.map((product) => ({ id: product.id, name: product.name, type: product.type as "physical" | "digital" })), variants: variants.flatMap((variant) => { const artwork = variant.product.sourceArtwork.versions[0]; return artwork ? [{ id: variant.id, productId: variant.productId, productName: variant.product.name, sku: variant.sku, type: variant.product.type as "physical" | "digital", size: variant.size, frame: variant.frame, finish: variant.finish, status: variant.status, artwork: { id: artwork.artworkId, title: variant.product.sourceArtwork.title, versionId: artwork.id, number: artwork.number, width: artwork.width, height: artwork.height, contentType: artwork.contentType, sha256: artwork.sha256 } }] : []; }), shops: access.role === "owner" ? await tx.shop.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 100 }) : [], orders: access.role === "owner" ? await tx.order.findMany({ where: { workspaceId }, select: { id: true, reference: true, shopId: true }, orderBy: { createdAt: "desc" }, take: 100 }) : [] };
            });
        },
        async listCollections(actor: WorkspaceActor, workspaceId: string) {
            return withWorkspaceAccess(database, actor, workspaceId, "collections:read", async (tx, access) => ({ access, total: await tx.collection.count({ where: { workspaceId } }), records: (await tx.collection.findMany({ where: { workspaceId }, include: { _count: { select: { products: true } } }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100 })).map((row) => ({ id: row.id, name: row.name, revision: row.revision, productCount: row._count.products, createdAt: row.createdAt, updatedAt: row.updatedAt })) }));
        },
        async getCollection(actor: WorkspaceActor, workspaceId: string, id: string) { return withWorkspaceAccess(database, actor, workspaceId, "collections:read", (tx, access) => collectionDetail(tx, access, id)); },
        async createCollection(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<CollectionDetail> {
            const input = collectionFields(value, ["name", "productIds", "requestKey"]), name = collectionText(input.name, "name"), requestKey = collectionUuid(input.requestKey, "requestKey");
            return withWorkspaceAccess(database, actor, workspaceId, "collections:edit", async (tx, access) => {
                const ids = await memberIds(tx, workspaceId, input.productIds ?? []), fingerprint = collectionHash({ name, productIds: ids });
                const existing = await tx.collection.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
                if (existing) {
                    if (existing.requestFingerprint !== fingerprint || existing.creatorId !== actor.id)
                        throw new CollectionValidationError("form", "This request key belongs to another collection.", 409);
                    return collectionDetail(tx, access, existing.id);
                }
                const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
                const row = await tx.collection.create({ data: { workspaceId, name, requestKey, requestFingerprint: fingerprint, creatorId: person.id, creatorName: person.name, createdAt: at, updatedAt: at } });
                for (const [position, productId] of ids.entries())
                    await tx.collectionProduct.create({ data: { collectionId: row.id, productId, workspaceId, position } });
                return collectionDetail(tx, access, row.id);
            });
        },
        async saveCollection(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<CollectionDetail> {
            const input = collectionFields(value, ["name", "productIds", "expectedRevision", "requestKey"]), name = collectionText(input.name, "name"), expectedRevision = collectionInteger(input.expectedRevision, "expectedRevision", 1, 1000000), requestKey = collectionUuid(input.requestKey, "requestKey");
            return withWorkspaceAccess(database, actor, workspaceId, "collections:edit", async (tx, access) => {
                const row = (await collectionDetail(tx, access, id)).collection, ids = await memberIds(tx, workspaceId, input.productIds), fingerprint = collectionHash({ id, name, productIds: ids, expectedRevision });
                const prior = await tx.collectionChange.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
                if (prior) {
                    if (prior.collectionId !== id || prior.actorId !== actor.id || prior.requestFingerprint !== fingerprint)
                        throw new CollectionValidationError("form", "This request key belongs to another collection change.", 409);
                    return collectionDetail(tx, access, id);
                }
                if (row.revision !== expectedRevision)
                    throw new CollectionValidationError("expectedRevision", "This collection has changed. Refresh before editing it.", 409);
                const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
                await tx.collectionProduct.deleteMany({ where: { collectionId: id, workspaceId } });
                for (const [position, productId] of ids.entries())
                    await tx.collectionProduct.create({ data: { collectionId: id, productId, workspaceId, position } });
                await tx.collection.update({ where: { id }, data: { name, revision: expectedRevision + 1, updatedAt: at } });
                await tx.collectionChange.create({ data: { collectionId: id, workspaceId, revision: expectedRevision + 1, name, productIds: json(ids), requestKey, requestFingerprint: fingerprint, actorId: person.id, actorName: person.name, createdAt: at } });
                return collectionDetail(tx, access, id);
            });
        },
        async previewSet(actor: WorkspaceActor, workspaceId: string, value: unknown) { const input = collectionFields(value, ["components"]); return withWorkspaceAccess(database, actor, workspaceId, "collections:edit", async (tx, access) => ({ access, ...await preview(tx, workspaceId, input.components) })); },
        async listSets(actor: WorkspaceActor, workspaceId: string, input: {
            q?: string;
            sku?: string;
        } = {}) {
            return withWorkspaceAccess(database, actor, workspaceId, "collections:read", async (tx, access) => { const where = { workspaceId, ...(input.sku ? { sku: normalizeSku(input.sku) } : input.q?.trim() ? { name: { contains: collectionText(input.q, "q"), mode: "insensitive" as const } } : {}) }; return { access, total: await tx.productSet.count({ where }), records: (await tx.productSet.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100 })).map(setRecord) }; });
        },
        async getSet(actor: WorkspaceActor, workspaceId: string, id: string): Promise<SetDetail> { return withWorkspaceAccess(database, actor, workspaceId, "collections:read", (tx, access) => getSetDetail(tx, access, id)); },
        async createSet(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<SetDetail> {
            const input = collectionFields(value, ["name", "sku", "requestKey", "components", "previewHash"]), name = collectionText(input.name, "name"), requestKey = collectionUuid(input.requestKey, "requestKey"), suppliedSku = collectionSku(input.sku);
            const fingerprint = collectionHash({ name, sku: suppliedSku, components: collectionComponents(input.components), previewHash: input.previewHash });
            try {
                return await withWorkspaceAccess(database, actor, workspaceId, "collections:edit", async (tx, access) => {
                    const prior = await tx.productSet.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
                    if (prior) {
                        if (prior.creatorId !== actor.id || prior.requestFingerprint !== fingerprint)
                            throw new CollectionValidationError("form", "This request key belongs to another set.", 409);
                        const first = await tx.productSetVersion.findUnique({ where: { setId_number: { setId: prior.id, number: 1 } } });
                        return getSetDetail(tx, access, prior.id, first?.id);
                    }
                    const proof = await preview(tx, workspaceId, input.components);
                    if (input.previewHash !== undefined && input.previewHash !== proof.previewHash)
                        throw new CollectionValidationError("previewHash", "The component preview has changed. Review it again before saving.", 409);
                    let sku = suppliedSku;
                    if (sku && await tx.catalogueSku.findUnique({ where: { workspaceId_sku: { workspaceId, sku } } }))
                        throw new CollectionValidationError("sku", "This SKU is already reserved by a single or set, including retired records.", 409);
                    while (!sku) {
                        const candidate = `SET-${randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`;
                        if (!await tx.catalogueSku.findUnique({ where: { workspaceId_sku: { workspaceId, sku: candidate } } }))
                            sku = candidate;
                    }
                    const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
                    const row = await tx.productSet.create({ data: { workspaceId, sku, name, requestKey, requestFingerprint: fingerprint, creatorId: person.id, creatorName: person.name, createdAt: at, updatedAt: at } });
                    const versionId = await saveVersion(tx, access, row, { name, components: proof.components, requestKey, fingerprint, at }, person);
                    return getSetDetail(tx, access, row.id, versionId);
                });
            }
            catch (error) {
                return conflict(error);
            }
        },
        async saveSetVersion(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<SetDetail> {
            const input = collectionFields(value, ["name", "expectedVersion", "requestKey", "components", "previewHash"]), name = collectionText(input.name, "name"), expectedVersion = collectionInteger(input.expectedVersion, "expectedVersion", 1, 1000000), requestKey = collectionUuid(input.requestKey, "requestKey");
            const fingerprint = collectionHash({ setId: id, name, expectedVersion, components: collectionComponents(input.components), previewHash: input.previewHash });
            return withWorkspaceAccess(database, actor, workspaceId, "collections:edit", async (tx, access) => {
                const row = await findSet(tx, workspaceId, id), prior = await tx.productSetVersion.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
                if (prior) {
                    if (prior.setId !== id || prior.actorId !== actor.id || prior.requestFingerprint !== fingerprint)
                        throw new CollectionValidationError("form", "This request key belongs to another set revision.", 409);
                    return getSetDetail(tx, access, id, prior.id);
                }
                if (row.status === "archived")
                    throw new CollectionValidationError("status", "A retired set retains its history but cannot have new versions.", 409);
                if (row.currentVersion !== expectedVersion)
                    throw new CollectionValidationError("expectedVersion", "This set has changed. Refresh and review its latest version.", 409);
                const proof = await preview(tx, workspaceId, input.components, true);
                if (input.previewHash !== undefined && input.previewHash !== proof.previewHash)
                    throw new CollectionValidationError("previewHash", "The component preview has changed. Review it again before saving.", 409);
                const current = await tx.productSetVersion.findUniqueOrThrow({ where: { setId_number: { setId: id, number: row.currentVersion } }, include: versionInclude });
                if (name === current.name && collectionHash(versionRecord(current).components) === collectionHash(proof.components))
                    return getSetDetail(tx, access, id, current.id);
                await assertActiveComponents(tx, workspaceId, proof.components);
                const versionId = await saveVersion(tx, access, row, { name, components: proof.components, requestKey, fingerprint, at: now() }, await getVerifiedWorkspaceActor(tx, actor));
                return getSetDetail(tx, access, id, versionId);
            });
        },
        async eligibility(actor: WorkspaceActor, workspaceId: string, id: string, input: {
            version: number;
            market: string;
        }) { return withWorkspaceAccess(database, actor, workspaceId, "collections:read", (tx, access) => eligible(tx, access, id, collectionInteger(input.version, "version", 1, 1000000), input.market)); },
        async setStatus(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<SetDetail> {
            const input = collectionFields(value, ["status", "version", "market"]);
            if (!["draft", "active", "archived"].includes(String(input.status)))
                throw new CollectionValidationError("status", "Choose Draft, Active or Retired.");
            return withWorkspaceAccess(database, actor, workspaceId, "collections:edit", async (tx, access) => {
                const row = await findSet(tx, workspaceId, id);
                if (row.status === "archived" && input.status !== "archived")
                    throw new CollectionValidationError("status", "Retirement preserves this SKU permanently.", 409);
                if (row.status === input.status && input.status !== "active")
                    return getSetDetail(tx, access, id);
                if (input.status === "active") {
                    const number = collectionInteger(input.version, "version", 1, 1000000);
                    if (number !== row.currentVersion)
                        throw new CollectionValidationError("version", "Only the current set version may be released.", 409);
                    const checked = await eligible(tx, access, id, number, collectionText(input.market, "market", 2));
                    if (!checked.productionReady)
                        throw new CollectionValidationError("eligibility", checked.blockers.map((blocker) => blocker.message).join(" "), 409);
                }
                await tx.productSet.update({ where: { id }, data: { status: input.status as string, updatedAt: now(), ...(input.status === "archived" ? { retiredAt: row.retiredAt ?? now() } : {}) } });
                return getSetDetail(tx, access, id);
            });
        },
        async resolveAtPurchase(actor: WorkspaceActor, workspaceId: string, id: string, input: {
            purchaseAt: string;
        }) { return withWorkspaceAccess(database, actor, workspaceId, "sets:purchase", async (tx, access) => { await findSet(tx, workspaceId, id); const at = collectionPurchaseAt(input.purchaseAt); const row = await tx.productSetVersion.findFirst({ where: { setId: id, workspaceId, effectiveAt: { lte: at } }, include: versionInclude, orderBy: [{ effectiveAt: "desc" }, { number: "desc" }] }); return { access, purchaseAt: at, version: row ? versionRecord(row) : null }; }); },
        async recordPurchase(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<SetPurchaseRecord> {
            const input = collectionFields(value, ["version", "market", "quantity", "purchaseAt", "requestKey", "orderId", "externalLineRef"]);
            const parsed = { version: collectionInteger(input.version, "version", 1, 1000000), market: normalizeMarket(input.market), quantity: collectionInteger(input.quantity, "quantity"), purchaseAt: collectionPurchaseAt(input.purchaseAt), requestKey: collectionUuid(input.requestKey, "requestKey"), orderId: collectionText(input.orderId, "orderId"), externalLineRef: collectionText(input.externalLineRef, "externalLineRef") };
            const fingerprint = collectionHash({ setId: id, ...parsed, purchaseAt: parsed.purchaseAt.toISOString() });
            return withWorkspaceAccess(database, actor, workspaceId, "sets:purchase", (tx, access) => recordPurchaseInTransaction(tx, access, actor, id, { ...parsed, fingerprint }, now()));
        },
        async recordTestPurchase(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<SetPurchaseRecord> {
            const input = collectionFields(value, ["version", "market", "quantity", "requestKey", "shopId"]), version = collectionInteger(input.version, "version", 1, 1000000), market = normalizeMarket(input.market), quantity = collectionInteger(input.quantity, "quantity"), requestKey = collectionUuid(input.requestKey, "requestKey"), shopId = collectionText(input.shopId, "shopId");
            const fingerprint = collectionHash({ testPurchase: true, setId: id, version, market, quantity, requestKey, shopId });
            return withWorkspaceAccess(database, actor, workspaceId, "sets:purchase", async (tx, access) => {
                const prior = await tx.orderLine.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, include: { setVersion: { select: { number: true } } } });
                if (prior) {
                    if (prior.actorId !== actor.id || prior.requestFingerprint !== fingerprint || prior.setId !== id)
                        throw new CollectionValidationError("requestKey", "This request key belongs to another test purchase.", 409);
                    return purchaseRecord(prior);
                }
                if (!await tx.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true } }))
                    throw new CollectionValidationError("shopId", "Choose a shop in this workspace.");
                const at = now(), orderId = randomUUID();
                await tx.order.create({ data: { id: orderId, ownerId: access.ownerId, workspaceId, shopId, reference: `Local set test ${requestKey}`, status: "local_test", createdAt: at, updatedAt: at } });
                return recordPurchaseInTransaction(tx, access, actor, id, { version, market, quantity, requestKey, orderId, externalLineRef: "local-test-line", purchaseAt: at, fingerprint }, at);
            });
        },
        async getOrderLine(actor: WorkspaceActor, workspaceId: string, lineId: string): Promise<SetPurchaseRecord> {
            return withWorkspaceAccess(database, actor, workspaceId, "sets:purchase", async (tx) => { const row = await tx.orderLine.findFirst({ where: { id: collectionUuid(lineId, "lineId"), workspaceId }, include: { setVersion: { select: { number: true } } } }); if (!row)
                throw new WorkspaceAccessError(404, "Order line not found in this workspace."); return purchaseRecord(row); });
        },
    };
}
