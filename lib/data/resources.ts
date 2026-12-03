import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";

import { assertSellerActor, type ResourceActor } from "@/lib/auth/access-policy";
import { getDatabase } from "@/lib/db";
import { resolvePersonalWorkspace } from "@/lib/data/workspaces";
import { WorkspaceAccessError, withWorkspaceAccess } from "@/lib/workspaces/access";
import { recordInitialListingVersion, updateListingForApproval } from "@/lib/workspaces/approvals";
import { etsyProofSelect, marketplaceConnectionStatus } from "@/lib/etsy/status";

export type ResourceName = "listings" | "shops" | "orders" | "connections";
type Value = string | null;
type Field = { required?: boolean; nullable?: boolean; max?: number; values?: readonly string[] };
type Fields = Record<string, Value | undefined>;

const definitions: Record<ResourceName, Record<string, Field>> = {
  listings: {
    title: { required: true, max: 200 },
    status: { values: ["draft", "active", "archived"] },
  },
  shops: {
    name: { required: true, max: 120 },
  },
  orders: {
    shopId: { required: true, max: 200 },
    listingId: { nullable: true, max: 200 },
    reference: { required: true, max: 200 },
    status: { values: ["pending", "fulfilled", "cancelled"] },
  },
  connections: {
    shopId: { required: true, max: 200 },
    marketplace: { required: true, values: ["etsy"] },
    externalShopId: { required: true, max: 200 },
  },
};

const baseSelect = { id: true, createdAt: true, updatedAt: true } as const;
const listingSelect = { ...baseSelect, title: true, status: true } as const;
const shopSelect = { ...baseSelect, name: true } as const;
const orderSelect = { ...baseSelect, shopId: true, listingId: true, reference: true, status: true } as const;
const connectionSelect = { ...baseSelect, shopId: true, marketplace: true, externalShopId: true, status: true, etsyVerification: { select: etsyProofSelect } } as const;
type StoredConnection = Prisma.MarketplaceConnectionGetPayload<{ select: typeof connectionSelect }>;
function connectionRecord(row: StoredConnection): ResourceRecord {
  return { id: row.id, shopId: row.shopId, marketplace: row.marketplace, externalShopId: row.externalShopId, status: marketplaceConnectionStatus(row), createdAt: row.createdAt, updatedAt: row.updatedAt };
}
type ReadDatabase = Pick<Prisma.TransactionClient, "listing" | "shop" | "order" | "marketplaceConnection">;

export type ResourceRecord = {
  id: string;
  title?: string;
  name?: string;
  status?: string;
  shopId?: string;
  listingId?: string | null;
  reference?: string;
  marketplace?: string;
  externalShopId?: string;
  createdAt: Date;
  updatedAt: Date;
};

export class ResourceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ResourceError";
  }
}

export function parseResourceName(value: string): ResourceName {
  if (!Object.hasOwn(definitions, value)) throw new ResourceError("Record not found.", 404);
  return value as ResourceName;
}

function validateId(id: string) {
  if (!id || id.length > 200) throw new ResourceError("Record not found.", 404);
}

function parseInput(resource: ResourceName, input: unknown, partial: boolean): Fields {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ResourceError("Provide a JSON object.", 400);
  }

  const fields = definitions[resource];
  const parsed: Fields = {};
  // Ownership comes only from the session's server-resolved personal workspace.
  const ignored = new Set(["id", "ownerId", "owner_id", "userId", "user_id", "workspaceId", "workspace_id", "role"]);
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(fields, key) && !ignored.has(key)) {
      throw new ResourceError(`Unsupported field: ${key}.`, 400);
    }
  }
  for (const [key, field] of Object.entries(fields)) {
    const value = (input as Record<string, unknown>)[key];
    if (value === undefined) {
      if (field.required && !partial) throw new ResourceError(`${key} is required.`, 400);
      continue;
    }
    if (value === null && field.nullable) {
      parsed[key] = null;
      continue;
    }
    if (typeof value !== "string" || !value.trim() || value.trim().length > (field.max ?? 200)) {
      throw new ResourceError(`${key} is invalid.`, 400);
    }
    const clean = value.trim();
    if (field.values && !field.values.includes(clean)) throw new ResourceError(`${key} is invalid.`, 400);
    parsed[key] = clean;
  }
  if (!Object.keys(parsed).length) throw new ResourceError("Provide at least one editable field.", 400);
  return parsed;
}

function databaseError(error: unknown): never {
  if (error instanceof Error && error.message.includes("Imported Etsy orders are read-only outside reconciliation")) throw new ResourceError("Imported Etsy orders are read-only outside reconciliation. Refresh them through Orders instead.", 409);
  if (error instanceof WorkspaceAccessError) throw new ResourceError(error.message, error.status);
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (code === "P2003") throw new ResourceError("Related record is unavailable, or this record is still in use.", 409);
  if (code === "P2002") throw new ResourceError("This record cannot be created with those details.", 409);
  if (code === "P2004" || code === "P2000") throw new ResourceError("Record details are invalid.", 400);
  throw error;
}

function optionalString(fields: Fields, key: string): string | undefined {
  const value = fields[key];
  return typeof value === "string" ? value : undefined;
}

function requiredString(fields: Fields, key: string): string {
  const value = optionalString(fields, key);
  if (!value) throw new ResourceError(`${key} is required.`, 400);
  return value;
}

async function findInWorkspace(database: ReadDatabase, resource: ResourceName, workspaceId: string, id: string): Promise<ResourceRecord> {
  const where = { id, workspaceId };
  const record = await (() => {
    switch (resource) {
      case "listings": return database.listing.findFirst({ where, select: listingSelect });
      case "shops": return database.shop.findFirst({ where, select: shopSelect });
      case "orders": return database.order.findFirst({ where, select: orderSelect });
      case "connections": return database.marketplaceConnection.findFirst({ where, select: connectionSelect }).then((row) => row ? connectionRecord(row) : null);
    }
  })();
  if (!record) throw new ResourceError("Record not found.", 404);
  return record;
}

async function verifyRelations(database: ReadDatabase, workspaceId: string, resource: ResourceName, fields: Fields) {
  if (resource !== "orders" && resource !== "connections") return;
  const shopId = optionalString(fields, "shopId");
  const listingId = optionalString(fields, "listingId");
  if (shopId && !await database.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true } })) {
    throw new ResourceError("Related record not found.", 404);
  }
  if (listingId && !await database.listing.findFirst({ where: { id: listingId, workspaceId }, select: { id: true } })) {
    throw new ResourceError("Related record not found.", 404);
  }
}

async function assertEditableConnectionMetadata(database: Prisma.TransactionClient, workspaceId: string, shopId: string) {
  const verified = await database.etsyShopConnection.findFirst({ where: { shopId, workspaceId }, select: { verifiedShopId: true, encryptedTokens: true } });
  const attempt = await database.etsyOAuthAttempt.findFirst({ where: { shopId, workspaceId, status: { in: ["pending", "processing", "candidate", "confirming"] } }, select: { id: true } });
  if (verified?.verifiedShopId || verified?.encryptedTokens || attempt) throw new ResourceError("Manage this shop's Etsy link through Connections. Generic metadata cannot replace or remove provider-verified authority.", 409);
}

// Injection is for tests and server-only composition. Callers must pass the
// authenticated session user, never an ID or role read from submitted input.
export function createResourceRepository(database: PrismaClient) {
  return {
    async list(actor: ResourceActor, resource: ResourceName, limit = 100): Promise<ResourceRecord[]> {
      assertSellerActor(actor);
      const safeLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 100, 100));
      const workspace = await resolvePersonalWorkspace(database, actor);
      const query = { where: { workspaceId: workspace.id }, orderBy: [{ createdAt: "desc" as const }, { id: "asc" as const }], take: safeLimit };
      switch (resource) {
        case "listings": return database.listing.findMany({ ...query, select: listingSelect });
        case "shops": return database.shop.findMany({ ...query, select: shopSelect });
        case "orders": return database.order.findMany({ ...query, select: orderSelect });
        case "connections": return (await database.marketplaceConnection.findMany({ ...query, select: connectionSelect })).map(connectionRecord);
      }
    },

    async get(actor: ResourceActor, resource: ResourceName, id: string): Promise<ResourceRecord> {
      assertSellerActor(actor);
      validateId(id);
      const workspace = await resolvePersonalWorkspace(database, actor);
      return findInWorkspace(database, resource, workspace.id, id);
    },

    async create(actor: ResourceActor, resource: ResourceName, input: unknown): Promise<ResourceRecord> {
      assertSellerActor(actor);
      const fields = parseInput(resource, input, false);
      const workspace = await resolvePersonalWorkspace(database, actor);
      await verifyRelations(database, workspace.id, resource, fields);
      const base = { id: randomUUID(), ownerId: workspace.ownerId, workspaceId: workspace.id };
      try {
        switch (resource) {
          case "listings": return await withWorkspaceAccess(database, actor, workspace.id, "edit", async (transaction) => {
            const listing = await transaction.listing.create({ data: { ...base, title: requiredString(fields, "title"), status: optionalString(fields, "status") } });
            await recordInitialListingVersion(transaction, actor, listing);
            return findInWorkspace(transaction, resource, workspace.id, listing.id);
          });
          case "shops": return await database.shop.create({
            data: { ...base, name: requiredString(fields, "name") }, select: shopSelect,
          });
          case "orders": return await database.order.create({
            data: { ...base, shopId: requiredString(fields, "shopId"), listingId: fields.listingId, reference: requiredString(fields, "reference"), status: optionalString(fields, "status") }, select: orderSelect,
          });
          case "connections": return await withWorkspaceAccess(database, actor, workspace.id, "manage", async (transaction) => {
            await verifyRelations(transaction, workspace.id, resource, fields);
            await assertEditableConnectionMetadata(transaction, workspace.id, requiredString(fields, "shopId"));
            return connectionRecord(await transaction.marketplaceConnection.create({ data: { ...base, shopId: requiredString(fields, "shopId"), marketplace: requiredString(fields, "marketplace"), externalShopId: requiredString(fields, "externalShopId") }, select: connectionSelect }));
          });
        }
      } catch (error) {
        databaseError(error);
      }
    },

    async update(actor: ResourceActor, resource: ResourceName, id: string, input: unknown): Promise<ResourceRecord> {
      assertSellerActor(actor);
      validateId(id);
      const fields = parseInput(resource, input, true);
      const workspace = await resolvePersonalWorkspace(database, actor);
      const where = { id, workspaceId: workspace.id };
      const updatedAt = new Date();
      try {
        if (resource === "listings") {
          return await withWorkspaceAccess(database, actor, workspace.id, "edit", async (transaction) => {
            await updateListingForApproval(transaction, actor, workspace.id, id, { title: optionalString(fields, "title"), status: optionalString(fields, "status") });
            return findInWorkspace(transaction, resource, workspace.id, id);
          });
        }
        if (resource === "connections") {
          return await withWorkspaceAccess(database, actor, workspace.id, "manage", async (transaction) => {
            const previous = await transaction.marketplaceConnection.findFirst({ where, select: { shopId: true } });
            if (!previous) throw new ResourceError("Record not found.", 404);
            await assertEditableConnectionMetadata(transaction, workspace.id, previous.shopId);
            if (fields.shopId && fields.shopId !== previous.shopId) await assertEditableConnectionMetadata(transaction, workspace.id, fields.shopId);
            await verifyRelations(transaction, workspace.id, resource, fields);
            await transaction.marketplaceConnection.updateMany({ where, data: { shopId: optionalString(fields, "shopId"), marketplace: optionalString(fields, "marketplace"), externalShopId: optionalString(fields, "externalShopId"), updatedAt } });
            return findInWorkspace(transaction, resource, workspace.id, id);
          });
        }
        return await database.$transaction(async (transaction) => {
          await verifyRelations(transaction, workspace.id, resource, fields);
          const result = await (() => {
            switch (resource) {
              case "shops": return transaction.shop.updateMany({ where, data: { name: optionalString(fields, "name"), updatedAt } });
              case "orders": return transaction.order.updateMany({
                where, data: { shopId: optionalString(fields, "shopId"), listingId: fields.listingId, reference: optionalString(fields, "reference"), status: optionalString(fields, "status"), updatedAt },
              });
            }
          })();
          if (result.count !== 1) throw new ResourceError("Record not found.", 404);
          return findInWorkspace(transaction, resource, workspace.id, id);
        });
      } catch (error) {
        databaseError(error);
      }
    },

    async delete(actor: ResourceActor, resource: ResourceName, id: string): Promise<void> {
      assertSellerActor(actor);
      validateId(id);
      const workspace = await resolvePersonalWorkspace(database, actor);
      const where = { id, workspaceId: workspace.id };
      try {
        if (resource === "connections") {
          await withWorkspaceAccess(database, actor, workspace.id, "manage", async (transaction) => {
            const record = await transaction.marketplaceConnection.findFirst({ where, select: { shopId: true } });
            if (!record) throw new ResourceError("Record not found.", 404);
            await assertEditableConnectionMetadata(transaction, workspace.id, record.shopId);
            await transaction.marketplaceConnection.deleteMany({ where });
          });
          return;
        }
        const result = await (() => {
          switch (resource) {
            case "listings": return database.listing.deleteMany({ where });
            case "shops": return database.shop.deleteMany({ where });
            case "orders": return database.order.deleteMany({ where });
          }
        })();
        if (result.count !== 1) throw new ResourceError("Record not found.", 404);
      } catch (error) {
        databaseError(error);
      }
    },
  };
}

export function listOwnedResources(actor: ResourceActor, resource: ResourceName) {
  return createResourceRepository(getDatabase()).list(actor, resource);
}

export function createOwnedResource(actor: ResourceActor, resource: ResourceName, input: unknown) {
  return createResourceRepository(getDatabase()).create(actor, resource, input);
}
