import "server-only";
import { assertProductActiveForNewWork, productLifecycleInTransaction, productLifecyclesInTransaction } from "@/lib/products/lifecycle";
import { assertImpactReviewRequired } from "@/lib/catalogue-impact/guard";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { normalizeSku, normalizeVariantOptions, optionalSku, productFields, productHash, productPage, productStatus, productText, productType, productUuid, ProductValidationError, type ProductType, type ProductVariantStatus } from "@/lib/products/policy";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
const productInclude = { sourceArtwork: { select: { id: true, title: true } } } as const;
const productReadSelect = { id: true, workspaceId: true, sourceArtworkId: true, name: true, type: true, requestKey: true, requestFingerprint: true, creatorId: true, creatorName: true, createdAt: true, updatedAt: true, ...productInclude } as const;
const linkInclude = {
  listing: { select: { id: true, title: true, status: true } }, shop: { select: { id: true, name: true } }, variant: { select: { sku: true } }
} as const;
type StoredProduct = Prisma.ProductGetPayload<{
  select: typeof productReadSelect;
}>;
type StoredLink = Prisma.ProductListingLinkGetPayload<{
  include: typeof linkInclude;
}>;
export type ProductRecord = {
  id: string;
  name: string;
  type: ProductType;
  status: string;
  retiredAt: Date | null;
  sourceArtwork: {
    id: string;
    title: string;
  };
  createdAt: Date;
  updatedAt: Date;
};
export type ProductListingRecord = {
  id: string;
  variantId: string;
  sku: string;
  listing: {
    id: string;
    title: string;
    status: string;
  };
  shop: {
    id: string;
    name: string;
  };
  channel: "etsy";
  createdAt: Date;
};
export type ProductVariantRecord = {
  id: string;
  sku: string;
  size: string | null;
  frame: string | null;
  finish: string | null;
  status: ProductVariantStatus;
  createdAt: Date;
  retiredAt: Date | null;
  links: ProductListingRecord[];
};
export type ProductDetail = {
  access: WorkspaceAccess;
  product: ProductRecord;
  variants: ProductVariantRecord[];
  links: ProductListingRecord[];
  candidateListings: {
    id: string;
    title: string;
    status: string;
  }[];
  shops: {
    id: string;
    name: string;
  }[];
  permissions: {
    canEdit: boolean;
  };
};
export type ProductOptions = {
  access: WorkspaceAccess;
  artworks: {
    id: string;
    title: string;
  }[];
  listings: {
    id: string;
    title: string;
    status: string;
  }[];
  shops: {
    id: string;
    name: string;
  }[];
};
export type ProductList = {
  access: WorkspaceAccess;
  total: number;
  page: number;
  pageSize: 20;
  query: string;
  matchedSku: string | null;
  setMatch: { id: string; name: string; sku: string; status: ProductVariantStatus; currentVersion: number } | null;
  match: {
    productId: string;
    variantId: string;
    sku: string;
    status: ProductVariantStatus;
  } | null;
  records: (ProductRecord & {
    variantCount: number;
    activeVariantCount: number;
    retiredVariantCount: number;
  })[];
};
function productRecord(row: StoredProduct & { status?: string; retiredAt?: Date | null }, lifecycle?: { status: string; retiredAt: Date | null }): ProductRecord {
  return {
    id: row.id, name: row.name, type: row.type as ProductType, status: lifecycle?.status ?? row.status ?? "active", retiredAt: lifecycle?.retiredAt ?? row.retiredAt ?? null, sourceArtwork: row.sourceArtwork, createdAt: row.createdAt, updatedAt: row.updatedAt
  };
}
function linkRecord(row: StoredLink): ProductListingRecord {
  return {
    id: row.id, variantId: row.variantId, sku: row.variant.sku, listing: row.listing, shop: row.shop, channel: "etsy", createdAt: row.createdAt
  };
}
async function product(transaction: Prisma.TransactionClient, workspaceId: string, id: string) {
  const row = await transaction.product.findFirst({ where: { id: productUuid(id, "productId"), workspaceId }, select: productReadSelect });
  if (!row)
    throw new WorkspaceAccessError(404, "Product not found in this workspace.");
  return row;
}
async function read(transaction: Prisma.TransactionClient, access: WorkspaceAccess, id: string): Promise<ProductDetail> {
  const row = await product(transaction, access.id, id);
  const variants = await transaction.productVariant.findMany({ where: { productId: id, workspaceId: access.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const links = await transaction.productListingLink.findMany({
    where: { productId: id, workspaceId: access.id }, include: linkInclude, orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });
  const mappedLinks = links.map(linkRecord);
  const candidateListings = await transaction.listing.findMany({
    where: { workspaceId: access.id, status: { not: "archived" } }, select: { id: true, title: true, status: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100
  });
  const shops = await transaction.shop.findMany({
    where: { workspaceId: access.id }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 100
  });
  return {
    access, product: productRecord(row, await productLifecycleInTransaction(transaction, access.id, id)), variants: variants.map((variant) => ({
      id: variant.id, sku: variant.sku, size: variant.size, frame: variant.frame, finish: variant.finish, status: variant.status as ProductVariantStatus, createdAt: variant.createdAt, retiredAt: variant.retiredAt, links: mappedLinks.filter((link) => link.variantId === variant.id)
    })), links: mappedLinks, candidateListings, shops, permissions: { canEdit: true }
  };
}
async function event(transaction: Prisma.TransactionClient, workspaceId: string, productId: string, variantId: string | null, actor: {
  id: string;
  name: string;
}, name: string, details: Prisma.InputJsonObject, at: Date) {
  await transaction.productEvent.create({
    data: {
      workspaceId, productId, variantId, event: name, details, actorId: actor.id, actorName: actor.name, createdAt: at
    }
  });
}
function duplicate(error: unknown): never {
  if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
    const details = "meta" in error ? JSON.stringify(error.meta) : "";
    if (details.includes("sku"))
      throw new ProductValidationError("sku", "This SKU is already reserved in the workspace, including retired variants. Choose another SKU.", 409);
    if (details.includes("request"))
      throw new ProductValidationError("form", "This request already belongs to another catalogue change. Refresh before retrying.", 409);
    throw new ProductValidationError("combination", "This size, frame and finish combination already exists in the product, including its retired variants.", 409);
  }
  throw error;
}
export function createProductService(configuration: {
  database: PrismaClient;
  now?: () => Date;
}) {
  const { database } = configuration;
  const clock = configuration.now ?? (() => new Date());
  function now() {
    const at = new Date(clock().getTime());
    if (!Number.isFinite(at.getTime()))
      throw new WorkspaceAccessError(400, "A valid server time is required.");
    return at;
  }
  async function setStatus(actor: WorkspaceActor, workspaceId: string, id: string, variantId: string, value: unknown): Promise<ProductDetail> {
    const input = productFields(value, ["status"]);
    const status = productStatus(input.status);
    return withWorkspaceAccess(database, actor, workspaceId, "products:edit", async (transaction, access) => {
      await product(transaction, workspaceId, id);
      const variant = await transaction.productVariant.findFirst({ where: { id: productUuid(variantId, "variantId"), productId: id, workspaceId } });
      if (!variant)
        throw new WorkspaceAccessError(404, "Variant not found in this product.");
      if (variant.status === status)
        return read(transaction, access, id);
      if (variant.status === "archived")
        throw new ProductValidationError("status", "A retired variant keeps its original SKU and history and cannot be reactivated.", 409);
      if (status === "archived") await assertImpactReviewRequired(transaction, workspaceId, { sourceKind: "variant", sourceId: variant.id, operation: "retire" });
      else await assertProductActiveForNewWork(transaction, workspaceId, id);
      const person = await getVerifiedWorkspaceActor(transaction, actor);
      const at = now();
      await transaction.productVariant.update({
        where: { id: variant.id }, data: { status, retiredAt: status === "archived" ? at : null, updatedAt: at }
      });
      await transaction.product.update({ where: { id }, data: { updatedAt: at }, select: { id: true } });
      await event(transaction, workspaceId, id, variant.id, person, "status_changed", { from: variant.status, to: status, sku: variant.sku }, at);
      return read(transaction, access, id);
    });
  }
  return {
    async options(actor: WorkspaceActor, workspaceId: string, input: {
      artworkId?: string;
    } = {}): Promise<ProductOptions> {
      return withWorkspaceAccess(database, actor, workspaceId, "products:read", async (transaction, access) => {
        const artworks = await transaction.artwork.findMany({
          where: { workspaceId, versions: { some: {} } }, select: { id: true, title: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100
        });
        if (input.artworkId && !artworks.some((artwork) => artwork.id === input.artworkId)) {
          const selected = await transaction.artwork.findFirst({
            where: { id: productText(input.artworkId, "artworkId"), workspaceId, versions: { some: {} } }, select: { id: true, title: true }
          });
          if (!selected)
            throw new ProductValidationError("artworkId", "Choose source artwork with a completed master in this workspace.");
          artworks.unshift(selected);
        }
        const listings = await transaction.listing.findMany({
          where: { workspaceId, status: { not: "archived" } }, select: { id: true, title: true, status: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100
        });
        const shops = await transaction.shop.findMany({
          where: { workspaceId }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 100
        });
        return { access, artworks, listings, shops };
      });
    },
    async listProducts(actor: WorkspaceActor, workspaceId: string, input: {
      q?: string;
      sku?: string;
      page?: number | string;
    } = {}): Promise<ProductList> {
      const page = productPage(input.page);
      const query = input.sku !== undefined ? normalizeSku(input.sku) : input.q?.trim() ? productText(input.q, "q") : "";
      return withWorkspaceAccess(database, actor, workspaceId, "products:read", async (transaction, access) => {
        let exactSku: string | null = null;
        if (query) {
          try {
            exactSku = normalizeSku(query);
          }
          catch {
          }
        }
        const matched = exactSku ? await transaction.productVariant.findUnique({
          where: { workspaceId_sku: { workspaceId, sku: exactSku } }, select: { id: true, productId: true, sku: true, status: true }
        }) : null;
        const matchedSet = exactSku ? await transaction.productSet.findUnique({ where: { workspaceId_sku: { workspaceId, sku: exactSku } }, select: { id: true, name: true, sku: true, status: true, currentVersion: true } }) : null;
        const where: Prisma.ProductWhereInput = {
          workspaceId,
          ...(matched ? { id: matched.productId }
            : matchedSet || input.sku !== undefined ? { id: { in: [] } }
              : query ? { name: { contains: query, mode: "insensitive" } } : {})
        };
        const total = await transaction.product.count({ where });
        const rows = await transaction.product.findMany({
          where, select: { ...productReadSelect, _count: { select: { variants: true } } }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 20, skip: (page - 1) * 20
        });
        const lifecycle = await productLifecyclesInTransaction(transaction, workspaceId, rows.map((row) => row.id));
        const grouped = rows.length ? await transaction.productVariant.groupBy({
          by: ["productId", "status"], where: { workspaceId, productId: { in: rows.map((row) => row.id) } }, _count: { _all: true }
        }) : [];
        return {
          access, total, page, pageSize: 20, query, matchedSku: matched?.sku ?? matchedSet?.sku ?? null, setMatch: matchedSet ? { ...matchedSet, status: matchedSet.status as ProductVariantStatus } : null, match: matched ? {
            productId: matched.productId, variantId: matched.id, sku: matched.sku, status: matched.status as ProductVariantStatus
          } : null, records: rows.map((row) => ({
            ...productRecord(row, lifecycle.get(row.id)), variantCount: row._count.variants, activeVariantCount: grouped.find((group) => group.productId === row.id && group.status === "active")?._count._all ?? 0, retiredVariantCount: grouped.find((group) => group.productId === row.id && group.status === "archived")?._count._all ?? 0
          }))
        };
      });
    },
    async getProduct(actor: WorkspaceActor, workspaceId: string, id: string): Promise<ProductDetail> {
      return withWorkspaceAccess(database, actor, workspaceId, "products:read", (transaction, access) => read(transaction, access, id));
    },
    async createProduct(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<ProductDetail> {
      const input = productFields(value, ["name", "type", "artworkId", "requestKey"]);
      const name = productText(input.name, "name");
      const type = productType(input.type);
      const artworkId = productText(input.artworkId, "artworkId");
      const requestKey = input.requestKey === undefined ? randomUUID() : productUuid(input.requestKey, "requestKey");
      const fingerprint = productHash({ name, type, artworkId });
      try {
        return await withWorkspaceAccess(database, actor, workspaceId, "products:edit", async (transaction, access) => {
          const existing = await transaction.product.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, select: productReadSelect });
          if (existing) {
            if (existing.requestFingerprint !== fingerprint || existing.creatorId !== actor.id)
              throw new ProductValidationError("form", "This request key belongs to another product.", 409);
            return read(transaction, access, existing.id);
          }
          const source = await transaction.artwork.findFirst({ where: { id: artworkId, workspaceId, versions: { some: {} } }, select: { id: true } });
          if (!source)
            throw new ProductValidationError("artworkId", "Choose source artwork with a completed master in this workspace.");
          const person = await getVerifiedWorkspaceActor(transaction, actor);
          const at = now();
          const row = await transaction.product.create({
            data: {
              workspaceId, sourceArtworkId: artworkId, name, type, requestKey, requestFingerprint: fingerprint, creatorId: person.id, creatorName: person.name, createdAt: at, updatedAt: at
            }, select: { id: true }
          });
          await event(transaction, workspaceId, row.id, null, person, "created", { name, type, sourceArtworkId: artworkId }, at);
          return read(transaction, access, row.id);
        });
      }
      catch (error) {
        return duplicate(error);
      }
    },
    async renameProduct(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<ProductDetail> {
      const input = productFields(value, ["name"]);
      const name = productText(input.name, "name");
      return withWorkspaceAccess(database, actor, workspaceId, "products:edit", async (transaction, access) => {
        const row = await product(transaction, workspaceId, id);
        if (row.name === name)
          return read(transaction, access, id);
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const at = now();
        await transaction.product.update({ where: { id }, data: { name, updatedAt: at }, select: { id: true } });
        await event(transaction, workspaceId, id, null, person, "renamed", { from: row.name, to: name }, at);
        return read(transaction, access, id);
      });
    },
    async addVariant(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<ProductDetail> {
      const input = productFields(value, ["sku", "size", "frame", "finish", "status", "requestKey"]);
      const suppliedSku = optionalSku(input.sku);
      const status = input.status === undefined ? "draft" : productStatus(input.status);
      if (status === "archived")
        throw new ProductValidationError("status", "Create the variant as Draft or Active, then retire it when needed.");
      const requestKey = input.requestKey === undefined ? randomUUID() : productUuid(input.requestKey, "requestKey");
      try {
        return await withWorkspaceAccess(database, actor, workspaceId, "products:edit", async (transaction, access) => {
          const row = await product(transaction, workspaceId, id);
          await assertProductActiveForNewWork(transaction, workspaceId, id);
          const options = normalizeVariantOptions({ size: input.size, frame: input.frame, finish: input.finish }, row.type as ProductType);
          const fingerprint = productHash({ productId: id, sku: suppliedSku, status, ...options });
          const previous = await transaction.productVariant.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
          if (previous) {
            if (previous.productId !== id || previous.creatorId !== actor.id || previous.requestFingerprint !== fingerprint)
              throw new ProductValidationError("form", "This request key belongs to another variant.", 409);
            return read(transaction, access, id);
          }
          let sku = suppliedSku;
          if (sku && await transaction.catalogueSku.findUnique({ where: { workspaceId_sku: { workspaceId, sku } }, select: { sku: true } }))
            throw new ProductValidationError("sku", "This SKU is already reserved in the workspace, including retired singles and sets. Choose another SKU.", 409);
          if (await transaction.productVariant.findUnique({
            where: { productId_combinationKey: { productId: id, combinationKey: options.combinationKey } }, select: { id: true }
          }))
            throw new ProductValidationError("combination", "This size, frame and finish combination already exists in this product, including retired variants.", 409);
          while (!sku) {
            const candidate = `PP-${randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`;
            if (!await transaction.catalogueSku.findUnique({ where: { workspaceId_sku: { workspaceId, sku: candidate } }, select: { sku: true } }))
              sku = candidate;
          }
          const person = await getVerifiedWorkspaceActor(transaction, actor);
          const at = now();
          const variant = await transaction.productVariant.create({
            data: {
              productId: id, workspaceId, sku, ...options, status, requestKey, requestFingerprint: fingerprint, creatorId: person.id, creatorName: person.name, createdAt: at, updatedAt: at
            }
          });
          await transaction.product.update({ where: { id }, data: { updatedAt: at }, select: { id: true } });
          await event(transaction, workspaceId, id, variant.id, person, "variant_added", { sku, size: options.size, frame: options.frame, finish: options.finish, status }, at);
          return read(transaction, access, id);
        });
      }
      catch (error) {
        return duplicate(error);
      }
    },
    setVariantStatus: setStatus,
    async retireVariant(actor: WorkspaceActor, workspaceId: string, id: string, variantId: string): Promise<ProductDetail> {
      return setStatus(actor, workspaceId, id, variantId, { status: "archived" });
    },
    async linkListing(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<ProductDetail> {
      const input = productFields(value, ["variantId", "listingId", "shopId", "channel"]);
      const variantId = productUuid(input.variantId, "variantId");
      const listingId = productText(input.listingId, "listingId");
      const shopId = productText(input.shopId, "shopId");
      if (input.channel !== "etsy")
        throw new ProductValidationError("channel", "Choose Etsy as this local listing destination.");
      return withWorkspaceAccess(database, actor, workspaceId, "products:edit", async (transaction, access) => {
        await product(transaction, workspaceId, id);
        const variant = await transaction.productVariant.findFirst({ where: { id: variantId, productId: id, workspaceId } });
        if (!variant)
          throw new ProductValidationError("variantId", "Choose a variant belonging to this product.");
        const existing = await transaction.productListingLink.findUnique({ where: { variantId_listingId_shopId_channel: { variantId, listingId, shopId, channel: "etsy" } } });
        if (existing)
          return read(transaction, access, id);
        await assertProductActiveForNewWork(transaction, workspaceId, id);
        if (variant.status === "archived")
          throw new ProductValidationError("variantId", "A retired variant keeps its historical links but cannot be added to another listing.", 409);
        const listing = await transaction.listing.findFirst({ where: { id: listingId, workspaceId, status: { not: "archived" } }, select: { id: true } });
        if (!listing)
          throw new ProductValidationError("listingId", "Choose a current listing in this workspace.");
        const shop = await transaction.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true } });
        if (!shop)
          throw new ProductValidationError("shopId", "Choose a local shop in this workspace.");
        const destination = await transaction.productListingLink.findFirst({
          where: { workspaceId, listingId, shopId, channel: "etsy", productId: { not: id } }, select: { id: true }
        });
        if (destination)
          throw new ProductValidationError("listingId", "This listing and shop destination already belongs to another product.", 409);
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const at = now();
        let link;
        try {
          link = await transaction.productListingLink.create({
            data: {
              workspaceId, productId: id, variantId, listingId, shopId, channel: "etsy", actorId: person.id, actorName: person.name, createdAt: at
            }
          });
        } catch (error) {
          if (error instanceof Error && error.message.includes("This listing editor retains another product"))
            throw new ProductValidationError("listingId", "This draft already chooses another product. Start a separate draft for a different product.", 409);
          throw error;
        }
        await event(transaction, workspaceId, id, variantId, person, "listing_linked", { linkId: link.id, listingId, shopId, channel: "etsy", sku: variant.sku }, at);
        return read(transaction, access, id);
      });
    }
  };
}
