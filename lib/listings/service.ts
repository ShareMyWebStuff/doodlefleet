import "server-only";
import { assertProductActiveForNewWork, productLifecycleInTransaction, productLifecyclesInTransaction } from "@/lib/products/lifecycle";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { assertWorkspacePermission, getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { recordInitialListingVersion, updateListingForApproval } from "@/lib/workspaces/approvals";
import { normalizeMarket } from "@/lib/suppliers/policy";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { assessListingFromSources, assessListingInTransaction, loadListingSourcesInTransaction, materializeListingSelectionsInTransaction, selectedListingMediaItemInTransaction, type ListingAssessmentInput, type ListingSourceBatch } from "@/lib/listings/assessment";
import {
  emptyListingEditor, LISTING_CHANNELS, LISTING_CURRENCIES, ListingEditorValidationError,
  listingEditorChoice as choice, listingEditorFields as fields, listingEditorHash as hash, listingEditorId as textId,
  listingEditorInteger as integer, listingEditorTags as tags, listingEditorText as text, listingEditorUuid as uuid, listingEditorVariants as selections,
  type ListingEditorDetail, type ListingEditorOptions, type ListingEditorRecord, type ListingLibraryFilters, type ListingLibraryRecord, type ListingLibraryResult,
} from "@/lib/listings/policy";
export type { ListingEditorDetail, ListingEditorOptions, ListingEditorRecord, ListingLibraryFilters, ListingLibraryRecord, ListingLibraryResult } from "@/lib/listings/policy";

const listingInclude = { editorState: true, productLinks: { select: { id: true, productId: true, variantId: true, shopId: true, channel: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } satisfies Prisma.ListingInclude;
type StoredListing = Prisma.ListingGetPayload<{ include: typeof listingInclude }>;
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
function record(row: StoredListing): ListingLibraryRecord { return { id: row.id, title: row.title, titleVersion: row.titleVersion, status: row.status, ownerId: row.ownerId, createdAt: row.createdAt, updatedAt: row.updatedAt }; }
function state(row: StoredListing): ListingEditorRecord {
  const saved = row.editorState;
  const result: ListingEditorRecord = saved ? { version: saved.version, productId: saved.productId, shopId: saved.shopId, channel: saved.channel as ListingEditorRecord["channel"], market: saved.market, currency: saved.currency as ListingEditorRecord["currency"], description: saved.description, tags: saved.tags as string[], variants: saved.variants as unknown as ListingEditorRecord["variants"], mediaPackVersionId: saved.mediaPackVersionId } : { ...emptyListingEditor, tags: [], variants: [] };
  if (result.productId) return result;
  // PP020 can link a previously saved title-only draft. Infer its retained
  // associations on reads without creating another listing or mutating GET.
  const productIds = [...new Set(row.productLinks.map((link) => link.productId))];
  const destinations = [...new Set(row.productLinks.map((link) => `${link.shopId}\u001f${link.channel}`))];
  const productId = productIds.length === 1 ? productIds[0] : null;
  const destination = destinations.length === 1 ? row.productLinks[0] : null;
  const variantIds = productId ? [...new Set(row.productLinks.filter((link) => link.productId === productId && (!destination || link.shopId === destination.shopId && link.channel === destination.channel)).map((link) => link.variantId))] : [];
  return { ...result, productId, shopId: result.shopId ?? destination?.shopId ?? null, channel: result.channel ?? (destination?.channel === "etsy" ? "etsy" : null), variants: result.variants.length ? result.variants : variantIds.map((variantId) => ({ variantId, enabled: true, pricingVersionId: null, priceOverrideMinor: null })) };
}
function assessmentInput(row: StoredListing, editor = state(row)): ListingAssessmentInput { return { workspaceId: row.workspaceId, listingId: row.id, title: row.title, ...editor }; }
// Local selective transformations reuse legacy inference without running the
// editor's pricing/materialisation or changing unrelated draft fields.
export { listing as readListingEditorInTransaction, state as listingEditorStateFromRow, detail as readListingDetailInTransaction };
function publicEditor(editor: ListingEditorRecord, access: WorkspaceAccess): ListingEditorRecord {
  if (access.role !== "reviewer") return editor;
  return { ...editor, variants: editor.variants.filter((variant) => variant.enabled).map((variant) => ({ ...variant, pricingVersionId: null, priceOverrideMinor: null })), mediaPackVersionId: null };
}
async function listing(tx: Prisma.TransactionClient, access: WorkspaceAccess, id: string, draftOnly = false, projection?: "product-feed" | "ebay-pilot"): Promise<StoredListing> {
  // A product-feed projection reads signed-off buyer-facing source data. It
  // never expands the delegated draft editor's normal reads or write grants.
  if (projection === "product-feed") assertWorkspacePermission(access, "product-feeds:read");
  if (projection === "ebay-pilot") assertWorkspacePermission(access, "ebay-pilot:read");
  const row = await tx.listing.findFirst({ where: { id: textId(id, "listingId"), workspaceId: access.id, ...(draftOnly || access.role !== "owner" && !projection ? { status: "draft" } : {}), ...(projection && access.role !== "owner" ? { OR: [{ status: "draft" }, { publicationSignoffs: { some: { workspaceId: access.id } } }] } : {}) }, include: listingInclude });
  if (!row) throw new WorkspaceAccessError(404, "Listing not found in this workspace.");
  return row;
}
async function options(tx: Prisma.TransactionClient, access: WorkspaceAccess, productId?: string | null, shopId?: string | null): Promise<ListingEditorOptions> {
  if (access.role === "reviewer") return { access, products: [], shops: [], channels: LISTING_CHANNELS };
  let products = await tx.product.findMany({ where: { workspaceId: access.id }, select: { id: true, name: true, type: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 200 });
  const lifecycles = await productLifecyclesInTransaction(tx, access.id, products.map((product) => product.id));
  products = products.filter((product) => { const lifecycle = lifecycles.get(product.id); return product.id === productId || lifecycle?.status !== "archived" && !lifecycle?.retiredAt; });
  if (productId && !products.some((product) => product.id === productId)) { const selected = await tx.product.findFirst({ where: { id: uuid(productId, "productId"), workspaceId: access.id }, select: { id: true, name: true, type: true } }); if (!selected) throw new ListingEditorValidationError("productId", "Choose a product in this workspace.", 404); products.push(selected); lifecycles.set(selected.id, await productLifecycleInTransaction(tx, access.id, selected.id)); }
  const shops = await tx.shop.findMany({ where: { workspaceId: access.id }, select: { id: true, name: true, configuration: { select: { channel: true } } }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 200 });
  if (shopId && !shops.some((shop) => shop.id === shopId)) { const selected = await tx.shop.findFirst({ where: { id: shopId, workspaceId: access.id }, select: { id: true, name: true, configuration: { select: { channel: true } } } }); if (!selected) throw new ListingEditorValidationError("shopId", "Choose a shop in this workspace.", 404); shops.push(selected); }
  return { access, products: products.map((product) => ({ ...product, status: lifecycles.get(product.id)?.status ?? "active" })), shops: shops.map((shop) => ({ id: shop.id, name: shop.name, channel: shop.configuration?.channel ?? "etsy" })), channels: LISTING_CHANNELS };
}
async function detail(tx: Prisma.TransactionClient, access: WorkspaceAccess, id: string, at: Date, projection?: "product-feed" | "ebay-pilot"): Promise<ListingEditorDetail> {
  const row = await listing(tx, access, id, false, projection), editor = state(row);
  const assessment = await assessListingInTransaction(tx, assessmentInput(row, editor), at, access.role);
  return { access, listing: record(row), editor: publicEditor(editor, access), assessment, options: await options(tx, access, editor.productId, editor.shopId), permissions: { canEdit: access.role !== "reviewer" && row.status === "draft" } };
}
function nullableUuid(value: unknown, field: string) { return value === null || value === undefined || value === "" ? null : uuid(value, field); }
function nullableId(value: unknown, field: string) { return value === null || value === undefined || value === "" ? null : textId(value, field); }
async function validateSources(tx: Prisma.TransactionClient, input: ListingAssessmentInput, at: Date): Promise<ListingSourceBatch> {
  const batch = await loadListingSourcesInTransaction(tx, [input], at);
  if (input.productId && !batch.products.has(input.productId)) throw new ListingEditorValidationError("productId", "Choose a product in this workspace.");
  if (input.shopId && !batch.shops.has(input.shopId)) throw new ListingEditorValidationError("shopId", "Choose a shop in this workspace.");
  if (input.variants.length && !input.productId) throw new ListingEditorValidationError("productId", "Link a product before choosing its variants.");
  for (const selection of input.variants) {
    if (!(batch.variants.get(input.productId ?? "") ?? []).some((variant) => variant.id === selection.variantId)) throw new ListingEditorValidationError("variantId", "Choose variants belonging to the linked workspace product.");
    if (selection.pricingVersionId) { const selected = batch.prices.get(selection.pricingVersionId); if (!selected || selected.variantId !== selection.variantId || selected.productId !== input.productId) throw new ListingEditorValidationError("pricingVersionId", "Choose an approved price for this exact workspace product variant."); }
  }
  if (input.mediaPackVersionId && batch.media.get(input.mediaPackVersionId)?.listingId !== input.listingId) throw new ListingEditorValidationError("mediaPackVersionId", "Choose an approved media pack belonging to this listing and workspace.");
  return batch;
}
async function syncCatalogueLinks(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, row: StoredListing, editor: ListingEditorRecord, sources: ListingSourceBatch, at: Date) {
  if (!editor.productId || !editor.shopId || editor.channel !== "etsy") return;
  const conflicting = await tx.productListingLink.findFirst({ where: { workspaceId: access.id, listingId: row.id, shopId: editor.shopId, channel: "etsy", productId: { not: editor.productId } }, select: { id: true } });
  if (conflicting) throw new ListingEditorValidationError("productId", "This listing destination retains catalogue links to another product. Start another draft for a different product.", 409);
  const person = await getVerifiedWorkspaceActor(tx, actor);
  for (const selection of editor.variants) {
    const variant = (sources.variants.get(editor.productId) ?? []).find((variant) => variant.id === selection.variantId);
    if (!selection.enabled || !variant || variant.status === "archived") continue;
    const existing = await tx.productListingLink.findUnique({ where: { variantId_listingId_shopId_channel: { variantId: variant.id, listingId: row.id, shopId: editor.shopId, channel: "etsy" } }, select: { id: true } });
    if (existing) continue;
    const link = await tx.productListingLink.create({ data: { workspaceId: access.id, productId: editor.productId, variantId: variant.id, listingId: row.id, shopId: editor.shopId, channel: "etsy", actorId: person.id, actorName: person.name, createdAt: at } });
    await tx.productEvent.create({ data: { workspaceId: access.id, productId: editor.productId, variantId: variant.id, actorId: person.id, actorName: person.name, event: "listing_linked", details: { linkId: link.id, listingId: row.id, shopId: editor.shopId, channel: "etsy", sku: variant.sku, source: "listing_editor" }, createdAt: at } });
  }
}
function dataFor(editor: ListingEditorRecord) { return { productId: editor.productId, shopId: editor.shopId, channel: editor.channel, market: editor.market, currency: editor.currency, description: editor.description, tags: json(editor.tags), variants: json(editor.variants), mediaPackVersionId: editor.mediaPackVersionId }; }
const editable = ["productId", "shopId", "channel", "market", "currency", "description", "tags", "variants", "mediaPackVersionId"] as const;
function parsed(input: Record<string, unknown>, current: ListingEditorRecord): ListingEditorRecord {
  return { version: current.version, productId: input.productId === undefined ? current.productId : nullableUuid(input.productId, "productId"), shopId: input.shopId === undefined ? current.shopId : nullableId(input.shopId, "shopId"), channel: input.channel === undefined ? current.channel : input.channel === null || input.channel === "" ? null : choice(input.channel, "channel", LISTING_CHANNELS), market: input.market === undefined ? current.market : normalizeMarket(input.market), currency: input.currency === undefined ? current.currency : choice(input.currency, "currency", LISTING_CURRENCIES), description: input.description === undefined ? current.description : text(input.description, "description", 10000, true), tags: input.tags === undefined ? current.tags : tags(input.tags), variants: input.variants === undefined ? current.variants : selections(input.variants), mediaPackVersionId: input.mediaPackVersionId === undefined ? current.mediaPackVersionId : nullableUuid(input.mediaPackVersionId, "mediaPackVersionId") };
}
export async function listListingLibraryInTransaction(tx: Prisma.TransactionClient, access: WorkspaceAccess, value: unknown, at: Date, allResults = false): Promise<ListingLibraryResult> {
  const input = fields(value, ["q", "shopId", "channel", "completeness", "page"]);
  const q = input.q === undefined ? "" : text(input.q, "query", 200, true), page = integer(typeof input.page === "string" && /^\d+$/u.test(input.page) ? Number(input.page) : input.page ?? 1, "page", 1, 1_000_000);
  const filters: ListingLibraryFilters = { q, page, shopId: nullableId(input.shopId, "shopId"), channel: input.channel === undefined || input.channel === null || input.channel === "" ? null : choice(input.channel, "channel", [...LISTING_CHANNELS, "unassigned"] as const), completeness: choice(input.completeness ?? "all", "completeness", ["all", "complete", "incomplete"] as const) };
  const rows = await tx.listing.findMany({ where: { workspaceId: access.id, ...(access.role === "owner" ? {} : { status: "draft" }), ...(q ? { title: { contains: q, mode: "insensitive" } } : {}) }, include: listingInclude, orderBy: [{ updatedAt: "desc" }, { id: "asc" }] });
  const candidates = rows.map((row) => ({ row, editor: state(row) })).filter(({ editor }) => (!filters.shopId || filters.shopId === "unassigned" ? !filters.shopId || !editor.shopId : editor.shopId === filters.shopId) && (!filters.channel || filters.channel === "unassigned" ? !filters.channel || !editor.channel : editor.channel === filters.channel));
  const sources = await loadListingSourcesInTransaction(tx, candidates.map(({ row, editor }) => assessmentInput(row, editor)), at);
  const records = candidates.map(({ row, editor }) => ({ listing: record(row), editor: publicEditor(editor, access), assessment: assessListingFromSources(assessmentInput(row, editor), sources, at, access.role) })).filter(({ assessment }) => filters.completeness === "all" || assessment.complete === (filters.completeness === "complete"));
  return { access, records: allResults ? records : records.slice((page - 1) * 25, page * 25), total: records.length, page, pageSize: 25, filters };
}

export function createListingLibraryService(configuration: { database: PrismaClient; storage?: ArtworkStorage; now?: () => Date }) {
  const { database, storage } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new ListingEditorValidationError("time", "Use a valid server time."); return at; }
  return {
    options(actor: WorkspaceActor, workspaceId: string, input: { productId?: string; shopId?: string } = {}) { return withWorkspaceAccess(database, actor, workspaceId, "read", (tx, access) => options(tx, access, input.productId, input.shopId)); },
    get(actor: WorkspaceActor, workspaceId: string, id: string) { return withWorkspaceAccess(database, actor, workspaceId, "read", (tx, access) => detail(tx, access, id, now())); },
    preview(actor: WorkspaceActor, workspaceId: string, id: string) { return withWorkspaceAccess(database, actor, workspaceId, "read", (tx, access) => detail(tx, access, id, now())); },
    list(actor: WorkspaceActor, workspaceId: string, value: unknown = {}): Promise<ListingLibraryResult> {
      return withWorkspaceAccess(database, actor, workspaceId, "read", (tx, access) => listListingLibraryInTransaction(tx, access, value, now()));
    },
    create(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<ListingEditorDetail> {
      const input = fields(value, ["requestKey", "title", ...editable]), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash({ ...input, requestKey: undefined });
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => {
        const existing = await tx.listingEditorState.findUnique({ where: { workspaceId_createRequestKey: { workspaceId, createRequestKey: requestKey } } });
        if (existing) { if (existing.createFingerprint !== fingerprint) throw new ListingEditorValidationError("requestKey", "This draft request belongs to different content.", 409); return detail(tx, access, existing.listingId, now()); }
        const at = now(), person = await getVerifiedWorkspaceActor(tx, actor), editor = parsed(input, emptyListingEditor);
        const product = editor.productId ? await tx.product.findFirst({ where: { id: editor.productId, workspaceId }, select: { name: true } }) : null;
        if (editor.productId && !product) throw new ListingEditorValidationError("productId", "Choose a product in this workspace.");
        if (editor.productId) await assertProductActiveForNewWork(tx, workspaceId, editor.productId);
        const title = input.title === undefined ? product?.name : text(input.title, "title");
        if (!title) throw new ListingEditorValidationError("title", "Enter a draft title or choose its source product.");
        editor.variants = await materializeListingSelectionsInTransaction(tx, workspaceId, editor.productId, editor.market, editor.currency, input.variants === undefined || !editor.variants.length ? undefined : editor.variants, at);
        const id = randomUUID();
        const created = await tx.listing.create({ data: { id, workspaceId, ownerId: access.ownerId, title, status: "draft", createdAt: at, updatedAt: at } });
        await recordInitialListingVersion(tx, actor, created);
        const row = await listing(tx, access, id, true), sources = await validateSources(tx, assessmentInput(row, editor), at);
        await tx.listingEditorState.create({ data: { listingId: id, workspaceId, ...dataFor(editor), createRequestKey: requestKey, createFingerprint: fingerprint, actorId: person.id, actorName: person.name, createdAt: at, updatedAt: at } });
        await syncCatalogueLinks(tx, access, actor, row, editor, sources, at);
        return detail(tx, access, id, at);
      });
    },
    save(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<ListingEditorDetail> {
      const input = fields(value, ["expectedVersion", "expectedTitleVersion", "requestKey", "title", "restoreTitleFromProduct", ...editable]), expectedVersion = integer(input.expectedVersion, "expectedVersion"), expectedTitleVersion = integer(input.expectedTitleVersion, "expectedTitleVersion", 1), requestKey = uuid(input.requestKey, "requestKey"), fingerprint = hash({ listingId: id, ...input, requestKey: undefined });
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => {
        const before = await listing(tx, access, id, true), current = state(before);
        if (before.editorState?.lastRequestKey === requestKey) { if (before.editorState.lastFingerprint !== fingerprint) throw new ListingEditorValidationError("requestKey", "This retry belongs to a different listing change.", 409); return detail(tx, access, id, now()); }
        if (current.version !== expectedVersion || before.titleVersion !== expectedTitleVersion) throw new ListingEditorValidationError("expectedVersion", "This listing or its title changed. Refresh before saving this draft.", 409);
        if (input.restoreTitleFromProduct !== undefined && typeof input.restoreTitleFromProduct !== "boolean") throw new ListingEditorValidationError("restoreTitleFromProduct", "Record whether to restore the current product title.");
        const at = now(), person = await getVerifiedWorkspaceActor(tx, actor), editor = parsed(input, current);
        if (before.productLinks.length && before.productLinks.some((link) => link.productId !== editor.productId)) throw new ListingEditorValidationError("productId", "This draft retains historical catalogue links. Start another draft to use a different product.", 409);
        const productChanged = current.productId !== editor.productId;
        if (productChanged && editor.productId) await assertProductActiveForNewWork(tx, workspaceId, editor.productId);
        editor.variants = await materializeListingSelectionsInTransaction(tx, workspaceId, editor.productId, editor.market, editor.currency, productChanged && (!input.variants || !editor.variants.length) ? undefined : editor.variants, at);
        const sources = await validateSources(tx, assessmentInput(before, editor), at);
        let title = input.title === undefined ? before.title : text(input.title, "title");
        if (input.restoreTitleFromProduct === true) { if (!editor.productId || !sources.products.has(editor.productId)) throw new ListingEditorValidationError("productId", "Link a product before restoring its title."); title = sources.products.get(editor.productId)!.name; }
        if (!(before.editorState?.productId === null && current.productId !== null) && title === before.title && hash({ ...editor, version: 0 }) === hash({ ...current, version: 0 })) return detail(tx, access, id, at);
        if (title !== before.title) await updateListingForApproval(tx, actor, workspaceId, id, { title }, true);
        else await tx.listing.update({ where: { id }, data: { updatedAt: at } });
        if (before.editorState) await tx.listingEditorState.update({ where: { listingId: id }, data: { ...dataFor(editor), version: { increment: 1 }, lastRequestKey: requestKey, lastFingerprint: fingerprint, actorId: person.id, actorName: person.name, updatedAt: at } });
        else await tx.listingEditorState.create({ data: { listingId: id, workspaceId, ...dataFor(editor), version: 1, lastRequestKey: requestKey, lastFingerprint: fingerprint, actorId: person.id, actorName: person.name, createdAt: at, updatedAt: at } });
        await syncCatalogueLinks(tx, access, actor, before, editor, sources, at);
        return detail(tx, access, id, at);
      });
    },
    async downloadMedia(actor: WorkspaceActor, workspaceId: string, id: string, itemId: string, expected: { versionId: string; checksum: string }) {
      const versionId = uuid(expected?.versionId, "versionId");
      if (typeof expected?.checksum !== "string" || !/^[a-f0-9]{64}$/u.test(expected.checksum)) throw new ListingEditorValidationError("checksum", "Use the exact selected gallery image checksum.");
      const token = await withWorkspaceAccess(database, actor, workspaceId, "read", async (tx, access) => {
        const row = await listing(tx, access, id), file = await selectedListingMediaItemInTransaction(tx, assessmentInput(row), textId(itemId, "itemId"), now());
        if (file.versionId !== versionId || file.checksum !== expected.checksum) throw new WorkspaceAccessError(404, "This image does not belong to the currently selected approved gallery version.");
        return { file, editorVersion: row.editorState?.version ?? 0, titleVersion: row.titleVersion };
      });
      if (!storage) throw new WorkspaceAccessError(503, "Private listing media storage is not configured.");
      const bytes = await storage.read(token.file.objectKey, token.file.byteSize);
      if (bytes.length !== token.file.byteSize || createHash("sha256").update(bytes).digest("hex") !== token.file.checksum) throw new WorkspaceAccessError(503, "The exact approved listing image failed its integrity check.");
      await withWorkspaceAccess(database, actor, workspaceId, "read", async (tx, access) => {
        const row = await listing(tx, access, id), file = await selectedListingMediaItemInTransaction(tx, assessmentInput(row), itemId, now());
        if ((row.editorState?.version ?? 0) !== token.editorVersion || row.titleVersion !== token.titleVersion || file.versionId !== versionId || file.checksum !== expected.checksum || file.objectKey !== token.file.objectKey || file.manifestHash !== token.file.manifestHash) throw new WorkspaceAccessError(409, "The saved draft gallery changed while this image was loading. Refresh its preview.");
      });
      return { bytes, filename: token.file.filename, contentType: token.file.contentType, sha256: token.file.checksum };
    },
  };
}
