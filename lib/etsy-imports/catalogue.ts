import "server-only";

import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { EtsyConfigurationError } from "@/lib/etsy/config";
import { EtsyProviderError } from "@/lib/etsy/provider";
import type { EtsyImportReadProgress } from "@/lib/etsy/import-provider";
import { EtsyImportValidationError, importHash, importId, importUuid, type EtsyImportBatchDetail, type EtsyRemoteListing } from "@/lib/etsy-imports/policy";

export const ETSY_CATALOGUE_STATES = ["active", "inactive", "sold_out", "draft", "expired", "deleted"] as const;
export type EtsyCatalogueState = typeof ETSY_CATALOGUE_STATES[number];
export type EtsyCatalogueAccess = { canRead: boolean; canState: boolean; canDelete: boolean; readApproved: boolean; stateApproved: boolean; deleteApproved: boolean };
export type EtsyCatalogueFilters = { q: string; state: EtsyCatalogueState | null; page: number };
export type EtsyCatalogueListing = {
  externalListingId: string; title: string; state: string; thumbnailUrl: string | null; etsyUrl: string | null; skus: string[];
  localListing: { id: string; title: string; status: string; href: string } | null;
  reviewHref: string; mappingRequired: boolean;
};
export type EtsyCatalogueRecord = {
  access: WorkspaceAccess;
  shop: { id: string; name: string; externalShopId: string | null; externalShopName: string | null; connected: boolean };
  permissions: EtsyCatalogueAccess; readIssue: string | null;
  sync: { status: string; interrupted: boolean; progress: EtsyImportReadProgress | null; lastError: string | null; lastSuccessfulRefresh: string | null; batchId: string | null; autoStart: boolean };
  filters: EtsyCatalogueFilters; records: EtsyCatalogueListing[]; total: number; pageCount: number;
};

type CatalogueConfiguration = {
  database: PrismaClient;
  preview: (actor: WorkspaceActor, workspaceId: string, shopId: string, requestKey: string, onProgress: (progress: EtsyImportReadProgress) => Promise<void>) => Promise<EtsyImportBatchDetail>;
  readAccess: (actor: WorkspaceActor, workspaceId: string, shopId: string) => Promise<EtsyCatalogueAccess>;
  checkRead: (actor: WorkspaceActor, workspaceId: string, shopId: string) => Promise<unknown>;
  now?: () => Date;
};
type Sync = Prisma.EtsyCatalogSyncGetPayload<object>;
type Proof = Prisma.EtsyShopConnectionGetPayload<object>;
const PAGE_SIZE = 24;
const LEASE_MS = 90_000;
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

export function etsyCatalogueFilters(value: Record<string, unknown> = {}): EtsyCatalogueFilters {
  const q = value.q === undefined ? "" : value.q;
  if (typeof q !== "string" || q.length > 200 || /[\u0000-\u001f\u007f]/u.test(q)) throw new EtsyImportValidationError("q", "Search using at most 200 characters.");
  const rawState = value.state === undefined || value.state === "" ? null : value.state;
  if (rawState !== null && !(ETSY_CATALOGUE_STATES as readonly unknown[]).includes(rawState)) throw new EtsyImportValidationError("state", "Choose a supported Etsy listing status.");
  const rawPage = value.page === undefined || value.page === "" ? "1" : String(value.page);
  if (!/^\d{1,5}$/u.test(rawPage) || Number(rawPage) < 1 || Number(rawPage) > 10000) throw new EtsyImportValidationError("page", "Choose a valid catalogue page.");
  return { q: q.trim(), state: rawState as EtsyCatalogueState | null, page: Number(rawPage) };
}

function progressRecord(value: Prisma.JsonValue): EtsyImportReadProgress | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!["listings", "inventory"].includes(String(row.phase)) || !Number.isSafeInteger(row.fetched) || !Number.isSafeInteger(row.checked) || Number(row.fetched) < 0 || Number(row.checked) < 0 || row.total !== null && (!Number.isSafeInteger(row.total) || Number(row.total) < 0)) return null;
  return row as unknown as EtsyImportReadProgress;
}

function safeError(error: unknown): string {
  if (error instanceof EtsyProviderError || error instanceof EtsyConfigurationError || error instanceof WorkspaceAccessError) return error.message.slice(0, 2000);
  return "The Etsy refresh was interrupted. Your last successful catalogue remains available. Retry the import.";
}

function safePublicUrl(value: unknown, externalId: string, image = false): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return null;
    if (image) { if (!url.hostname.endsWith(".etsystatic.com")) return null; }
    else if (!["www.etsy.com", "etsy.com"].includes(url.hostname) || !(url.pathname === `/listing/${externalId}` || url.pathname.startsWith(`/listing/${externalId}/`))) return null;
    return url.href;
  } catch { return null; }
}

async function shopContext(tx: Prisma.TransactionClient, workspaceId: string, shopId: string) {
  const shop = await tx.shop.findFirst({ where: { id: importId(shopId, "shopId"), workspaceId }, select: { id: true, name: true } });
  if (!shop) throw new WorkspaceAccessError(404, "Shop not found in this workspace.");
  const proof = await tx.etsyShopConnection.findFirst({ where: { shopId, workspaceId } });
  return { shop, proof };
}

function connected(proof: Proof | null): proof is Proof & { connectionId: string; verifiedShopId: string; verifiedShopName: string } {
  return Boolean(proof?.status === "connected" && proof.connectionId && proof.verifiedShopId && proof.verifiedShopName && proof.encryptedTokens && proof.lastSuccessfulCheck);
}

function sameConnection(row: Pick<Sync, "connectionId" | "generation" | "externalShopId">, proof: Proof) {
  return row.connectionId === proof.connectionId && row.generation === proof.generation && row.externalShopId === proof.verifiedShopId;
}

export function createEtsyCatalogueService(configuration: CatalogueConfiguration) {
  const { database } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new EtsyImportValidationError("time", "Use a valid server time."); return at; }

  async function capabilities(actor: WorkspaceActor, workspaceId: string, shopId: string) {
    let readIssue: string | null = null;
    const permissions = await configuration.readAccess(actor, workspaceId, shopId);
    if (!permissions.canRead) {
      try { await configuration.checkRead(actor, workspaceId, shopId); }
      catch (error) { readIssue = safeError(error); }
      readIssue ??= "Authorise listing-read access for this Etsy shop to load its catalogue.";
    }
    return { permissions, readIssue };
  }

  async function get(actor: WorkspaceActor, workspaceId: string, shopId: string, value: Record<string, unknown> = {}): Promise<EtsyCatalogueRecord> {
    const filters = etsyCatalogueFilters(value);
    const result = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
      const { shop, proof } = await shopContext(tx, workspaceId, shopId);
      const sync = await tx.etsyCatalogSync.findUnique({ where: { shopId } });
      const externalShopId = proof?.verifiedShopId ?? null;
      const stored = sync?.latestBatchId ? await tx.etsyImportBatch.findFirst({ where: { id: sync.latestBatchId, workspaceId, shopId, externalShopId: externalShopId ?? "" } }) : null;
      const batch = stored ?? (externalShopId ? await tx.etsyImportBatch.findFirst({ where: { workspaceId, shopId, externalShopId, source: "etsy" }, orderBy: [{ sequence: "desc" }, { id: "asc" }] }) : null);
      const records: EtsyCatalogueListing[] = [];
      let total = 0;
      if (batch) {
        // A confirmed marketplace action newer than this snapshot changes its
        // displayed Etsy state. Imported evidence and local drafts stay intact.
        const source = Prisma.sql`WITH last_actions AS (
          SELECT DISTINCT ON (j.external_listing_id) j.external_listing_id, j.action, j.confirmed_at
          FROM etsy_lifecycle_jobs j
          WHERE j.workspace_id = ${workspaceId} AND j.shop_id = ${shopId} AND j.external_shop_id = ${batch.externalShopId}
            AND j.status = 'completed' AND j.confirmed_at IS NOT NULL
          ORDER BY j.external_listing_id, j.confirmed_at DESC, j.id DESC
        ), source_items AS (
          SELECT i.id, i.external_listing_id, i.payload, i.snapshot_hash, i.batch_id AS source_batch_id,
            ${batch.createdAt}::timestamptz AS snapshot_at, false AS tombstone
          FROM etsy_import_items i WHERE i.workspace_id = ${workspaceId} AND i.batch_id = ${batch.id}::uuid
          UNION ALL
          SELECT archived.id, archived.external_listing_id, archived.payload, archived.snapshot_hash,
            archived.batch_id, archived.created_at, true
          FROM last_actions action
          JOIN LATERAL (
            SELECT i.id, i.external_listing_id, i.payload, i.snapshot_hash, i.batch_id, b.created_at
            FROM etsy_import_items i JOIN etsy_import_batches b ON b.id = i.batch_id AND b.workspace_id = i.workspace_id
            WHERE i.workspace_id = ${workspaceId} AND b.shop_id = ${shopId} AND b.external_shop_id = ${batch.externalShopId}
              AND b.source = 'etsy' AND i.external_listing_id = action.external_listing_id
            ORDER BY b.sequence DESC, i.id LIMIT 1
          ) archived ON true
          WHERE action.action = 'delete' AND NOT EXISTS (
            SELECT 1 FROM etsy_import_items current WHERE current.workspace_id = ${workspaceId}
              AND current.batch_id = ${batch.id}::uuid AND current.external_listing_id = action.external_listing_id
          )
        ), catalogue AS (
          SELECT i.*, CASE WHEN i.tombstone THEN 'deleted' WHEN action.confirmed_at > i.snapshot_at THEN
            CASE action.action WHEN 'activate' THEN 'active' WHEN 'deactivate' THEN 'inactive' WHEN 'delete' THEN 'deleted' ELSE i.payload->>'state' END
            ELSE i.payload->>'state' END AS remote_state
          FROM source_items i LEFT JOIN last_actions action ON action.external_listing_id = i.external_listing_id
        )`;
        const search = `%${filters.q.replace(/[\\%_]/gu, "\\$&")}%`;
        const conditions = Prisma.sql`WHERE (${filters.state}::text IS NULL OR remote_state = ${filters.state})
          AND (${filters.q} = '' OR payload->>'title' ILIKE ${search} OR external_listing_id ILIKE ${search}
            OR EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'variations') v WHERE v->>'sku' ILIKE ${search}))`;
        const count = await tx.$queryRaw<{ count: number }[]>(Prisma.sql`${source} SELECT count(*)::int AS count FROM catalogue ${conditions}`);
        total = count[0]?.count ?? 0;
        const rows = await tx.$queryRaw<{ id: string; external_listing_id: string; payload: Prisma.JsonValue; snapshot_hash: string; remote_state: string; source_batch_id: string }[]>(Prisma.sql`${source} SELECT * FROM catalogue ${conditions} ORDER BY lower(payload->>'title'), external_listing_id LIMIT ${PAGE_SIZE} OFFSET ${(filters.page - 1) * PAGE_SIZE}`);
        const links = await tx.etsyExternalListing.findMany({ where: { workspaceId, shopId, externalShopId: batch.externalShopId, externalListingId: { in: rows.map((row) => row.external_listing_id) } }, select: { externalListingId: true, listing: { select: { id: true, title: true, status: true } }, variations: { select: { active: true, variantId: true } } } });
        const linked = new Map(links.map((row) => [row.externalListingId, row]));
        for (const row of rows) {
          if (importHash(row.payload) !== row.snapshot_hash) throw new WorkspaceAccessError(503, "This stored Etsy catalogue failed its integrity check. Refresh the shop catalogue.");
          const payload = row.payload as unknown as EtsyRemoteListing;
          const link = linked.get(row.external_listing_id);
          records.push({
            externalListingId: row.external_listing_id, title: payload.title, state: row.remote_state,
            thumbnailUrl: safePublicUrl(payload.thumbnailUrl, row.external_listing_id, true), etsyUrl: safePublicUrl(payload.url, row.external_listing_id),
            skus: [...new Set(payload.variations.flatMap((variation) => variation.sku ? [variation.sku] : []))],
            localListing: link ? { ...link.listing, href: `/workspaces/${workspaceId}/listings/${link.listing.id}` } : null,
            reviewHref: `/workspaces/${workspaceId}/etsy-imports/${row.source_batch_id}#etsy-listing-${row.external_listing_id}`,
            mappingRequired: !link || !link.variations.some((variation) => variation.active) || link.variations.some((variation) => variation.active && !variation.variantId),
          });
        }
      }
      return { access, shop: { ...shop, externalShopId, externalShopName: proof?.verifiedShopName ?? null, connected: connected(proof) }, sync, batch, records, total };
    });
    const allowed = await capabilities(actor, workspaceId, shopId);
    return {
      access: result.access, shop: result.shop, ...allowed, filters, records: result.records, total: result.total, pageCount: Math.max(1, Math.ceil(result.total / PAGE_SIZE)),
      sync: {
        status: result.sync?.status ?? (result.batch ? "succeeded" : "idle"),
        interrupted: Boolean(result.sync?.status === "running" && (!result.sync.leaseExpiresAt || result.sync.leaseExpiresAt <= now())),
        progress: result.sync ? progressRecord(result.sync.progress) : null,
        lastError: result.sync?.lastError ?? null,
        lastSuccessfulRefresh: (result.sync?.lastSuccessfulRefresh ?? result.batch?.createdAt)?.toISOString() ?? null,
        batchId: result.batch?.id ?? null,
        autoStart: allowed.permissions.canRead && result.shop.connected && !result.batch && (!result.sync || result.sync.status === "idle"),
      },
    };
  }

  async function queue(actor: WorkspaceActor, workspaceId: string, shopId: string, mode: "ensure" | "refresh" | "retry", requestKey?: string) {
    if (mode === "ensure") {
      const allowed = await capabilities(actor, workspaceId, shopId);
      if (!allowed.permissions.canRead) return get(actor, workspaceId, shopId);
    } else await configuration.checkRead(actor, workspaceId, shopId);
    await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
      const { proof } = await shopContext(tx, workspaceId, shopId);
      if (!connected(proof)) throw new EtsyImportValidationError("shopId", "Connect and confirm this Etsy shop before importing its listings.", 409);
      const previous = await tx.etsyCatalogSync.findUnique({ where: { shopId } }), at = now();
      if (previous?.status === "running" && previous.leaseExpiresAt && previous.leaseExpiresAt > at && sameConnection(previous, proof)) return;
      if (previous?.status === "queued" && sameConnection(previous, proof)) return;
      const latest = await tx.etsyImportBatch.findFirst({ where: { workspaceId, shopId, externalShopId: proof.verifiedShopId, source: "etsy" }, orderBy: [{ sequence: "desc" }, { id: "asc" }] });
      if (mode === "ensure" && latest) {
        await tx.etsyCatalogSync.upsert({ where: { shopId }, create: { shopId, workspaceId, status: "succeeded", latestBatchId: latest.id, lastSuccessfulRefresh: latest.createdAt, connectionId: proof.connectionId, generation: proof.generation, externalShopId: proof.verifiedShopId }, update: { status: "succeeded", latestBatchId: latest.id, lastSuccessfulRefresh: latest.createdAt, connectionId: proof.connectionId, generation: proof.generation, externalShopId: proof.verifiedShopId, leaseId: null, leaseExpiresAt: null, lastError: null } });
        return;
      }
      const key = mode === "retry" && previous?.requestKey ? previous.requestKey : requestKey ?? randomUUID();
      if (previous?.requestKey === key && previous.status === "succeeded") return;
      if (mode === "refresh" && await tx.etsyImportBatch.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey: key } } })) return;
      const data = { status: "queued", requestKey: key, connectionId: proof.connectionId, generation: proof.generation, externalShopId: proof.verifiedShopId, lastError: null, progress: json({ phase: "listings", fetched: 0, checked: 0, total: null }), leaseId: null, leaseExpiresAt: null, startedAt: at, updatedAt: at };
      await tx.etsyCatalogSync.upsert({ where: { shopId }, create: { shopId, workspaceId, ...data }, update: data });
    });
    return get(actor, workspaceId, shopId);
  }

  async function run(actor: WorkspaceActor, workspaceId: string, shopId: string) {
    await configuration.checkRead(actor, workspaceId, shopId);
    const claim = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
      const { proof } = await shopContext(tx, workspaceId, shopId), sync = await tx.etsyCatalogSync.findUnique({ where: { shopId } });
      if (!sync || sync.status !== "queued") return null;
      if (!connected(proof) || !sameConnection(sync, proof)) throw new EtsyImportValidationError("shopId", "The Etsy connection changed. Reopen this shop before retrying its import.", 409);
      if (!sync.requestKey) throw new WorkspaceAccessError(409, "This catalogue import has no request identity. Start a new refresh.");
      const at = now(), leaseId = randomUUID();
      await tx.etsyCatalogSync.update({ where: { shopId }, data: { status: "running", leaseId, leaseExpiresAt: new Date(at.getTime() + LEASE_MS), updatedAt: at } });
      return { ...sync, leaseId, requestKey: sync.requestKey };
    });
    if (!claim) return get(actor, workspaceId, shopId);
    const onProgress = async (progress: EtsyImportReadProgress) => {
      await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
        const { proof } = await shopContext(tx, workspaceId, shopId);
        if (!connected(proof) || !sameConnection(claim, proof)) throw new WorkspaceAccessError(409, "The Etsy connection changed during this import. Retry from the current shop.");
        const at = now();
        const changed = await tx.etsyCatalogSync.updateMany({ where: { shopId, workspaceId, status: "running", leaseId: claim.leaseId, requestKey: claim.requestKey }, data: { progress: json(progress), leaseExpiresAt: new Date(at.getTime() + LEASE_MS), updatedAt: at } });
        if (changed.count !== 1) throw new WorkspaceAccessError(409, "A newer catalogue action replaced this import.");
      });
    };
    try {
      const result = await configuration.preview(actor, workspaceId, shopId, claim.requestKey, onProgress);
      await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
        const { proof } = await shopContext(tx, workspaceId, shopId);
        if (!connected(proof) || !sameConnection(claim, proof)) throw new WorkspaceAccessError(409, "The Etsy connection changed before this import finished.");
        await tx.etsyCatalogSync.updateMany({ where: { shopId, workspaceId, status: "running", leaseId: claim.leaseId, requestKey: claim.requestKey }, data: { status: "succeeded", latestBatchId: result.batch.id, lastSuccessfulRefresh: now(), lastError: null, leaseId: null, leaseExpiresAt: null, progress: json({ phase: "inventory", fetched: result.batch.total, checked: result.batch.total, total: result.batch.total }), updatedAt: now() } });
      });
    } catch (error) {
      await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx) => {
        await tx.etsyCatalogSync.updateMany({ where: { shopId, workspaceId, status: "running", leaseId: claim.leaseId, requestKey: claim.requestKey }, data: { status: "failed", lastError: safeError(error), leaseId: null, leaseExpiresAt: null, updatedAt: now() } });
      });
    }
    return get(actor, workspaceId, shopId);
  }

  return {
    get,
    ensure: (actor: WorkspaceActor, workspaceId: string, shopId: string) => queue(actor, workspaceId, shopId, "ensure"),
    refresh: (actor: WorkspaceActor, workspaceId: string, shopId: string, input: { requestKey: unknown }) => queue(actor, workspaceId, shopId, "refresh", importUuid(input.requestKey, "requestKey")),
    retry: (actor: WorkspaceActor, workspaceId: string, shopId: string) => queue(actor, workspaceId, shopId, "retry"),
    run,
  };
}
