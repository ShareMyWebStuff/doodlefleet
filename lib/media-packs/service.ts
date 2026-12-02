import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { MediaHeroReview, Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { defaultMediaRequirements, MEDIA_KINDS, mediaAlt, mediaChannel, mediaChecksum, mediaFields, mediaHash, mediaNotes, mediaPage, mediaRequirements, mediaRevision, mediaText, mediaUuid, type MediaKind, type MediaRequirements } from "@/lib/media-packs/policy";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";

const sceneInclude = { render: true, decision: true, templateVersion: { select: { name: true } } } as const;
const itemInclude = { scene: { include: sceneInclude }, asset: true } as const;
const revisionInclude = { items: { include: itemInclude, orderBy: { position: "asc" as const } }, ownHeroReview: true, inheritedHeroReview: true } as const;
const packInclude = { listing: { select: { id: true, title: true, status: true } }, shop: { select: { id: true, name: true } } } as const;
type StoredItem = Prisma.MediaPackRevisionItemGetPayload<{ include: typeof itemInclude }>;
type StoredRevision = Prisma.MediaPackRevisionGetPayload<{ include: typeof revisionInclude }>;
type SourceScene = Prisma.SceneRevisionGetPayload<{ include: typeof sceneInclude }>;
export type MediaPackSource = { kind: "scene" | "asset"; sceneRevisionId?: string; assetId?: string; checksum: string; filename: string; contentType: string; byteSize: number; width: number; height: number; label: string; scene?: { batchId: string; imageId: string; revision: number; templateName: string } };
export type MediaPackItemRecord = { id: string; kind: MediaKind; altText: string; position: number; source: MediaPackSource };
export type MediaHeroReviewRecord = { id: string; itemId: string; sourceChecksum: string; actorName: string; createdAt: Date | string; notes: string | null };
export type MediaPackRevisionRecord = { id: string; number: number; fingerprint: string; heroId: string | null; requirements: MediaRequirements; items: MediaPackItemRecord[]; actorName: string; createdAt: Date; heroReview: MediaHeroReviewRecord | null };
export type MediaPackManifest = { listing: { id: string; title: string }; destination: { shopId: string; shopName: string; channel: "etsy" }; heroId: string; requirements: MediaRequirements; items: MediaPackItemRecord[]; heroReview: MediaHeroReviewRecord | null };
export type MediaPackVersionRecord = { id: string; number: number; revision: number; manifestHash: string; manifest: MediaPackManifest; actorName: string; createdAt: Date };
export type MediaPackDetail = { access: WorkspaceAccess; pack: { id: string; listing: { id: string; title: string; status: string }; destination: { shopId: string; shopName: string; channel: "etsy" }; currentRevision: number; createdAt: Date; updatedAt: Date }; current: MediaPackRevisionRecord; history: MediaPackRevisionRecord[]; versions: MediaPackVersionRecord[]; checks: { ready: boolean; failures: string[]; heroReviewed: boolean }; permissions: { canEdit: boolean; canApprove: boolean } };
export type MediaPackOptions = { access: WorkspaceAccess; listings: { id: string; title: string; status: string }[]; shops: { id: string; name: string }[]; scenes: (MediaPackSource & { kind: "scene"; sceneRevisionId: string })[]; permissions: { canEdit: boolean; canApprove: boolean } };
function clone<T>(value: unknown): T { return JSON.parse(JSON.stringify(value)) as T; }
function permissions(access: WorkspaceAccess) { return { canEdit: true, canApprove: access.role === "owner" }; }
function sceneSource(row: SourceScene): MediaPackSource & { kind: "scene"; sceneRevisionId: string } {
  const render = row.render;
  if (row.decision?.decision !== "approved" || row.decision.outputChecksum !== render.outputSha256 || row.decision.settingsHash !== row.settingsHash || render.status !== "completed" || !render.outputSha256 || !render.outputByteSize || !render.outputWidth || !render.outputHeight || render.outputContentType !== "image/png") throw new WorkspaceAccessError(400, "Choose a completed and approved scene image from this workspace.");
  return { kind: "scene", sceneRevisionId: row.id, checksum: render.outputSha256, filename: `scene-${row.imageId}-v${row.number}.png`, contentType: render.outputContentType, byteSize: render.outputByteSize, width: render.outputWidth, height: render.outputHeight, label: `${row.templateVersion.name} · scene version ${row.number}`, scene: { batchId: row.batchId, imageId: row.imageId, revision: row.number, templateName: row.templateVersion.name } };
}
function itemSource(row: StoredItem): MediaPackSource {
  if (row.scene) return sceneSource(row.scene);
  const asset = row.asset;
  if (!asset || asset.status !== "completed" || !asset.sha256 || !asset.width || !asset.height) throw new WorkspaceAccessError(503, "A retained gallery image is incomplete. Retry after restoring that exact private source.");
  return { kind: "asset", assetId: asset.id, checksum: asset.sha256, filename: asset.filename, contentType: asset.contentType, byteSize: asset.byteSize, width: asset.width, height: asset.height, label: asset.filename };
}
function sourceFingerprint(item: MediaPackItemRecord) { return mediaHash({ id: item.id, source: item.source.kind === "scene" ? { kind: "scene", sceneRevisionId: item.source.sceneRevisionId } : { kind: "asset", assetId: item.source.assetId }, checksum: item.source.checksum }); }
function proof(row: StoredRevision): MediaHeroReview | null {
  const result = row.ownHeroReview ?? row.inheritedHeroReview; if (!result || !row.heroId) return null;
  const hero = row.items.find((item) => item.itemId === row.heroId); if (!hero) return null;
  const record = { id: hero.itemId, kind: hero.kind as MediaKind, altText: hero.altText, position: hero.position, source: itemSource(hero) };
  return result.itemId === row.heroId && result.sourceChecksum === record.source.checksum && result.sourceFingerprint === sourceFingerprint(record) ? result : null;
}
function reviewRecord(row: MediaHeroReview | null): MediaHeroReviewRecord | null { return row ? { id: row.id, itemId: row.itemId, sourceChecksum: row.sourceChecksum, actorName: row.actorName, createdAt: row.createdAt, notes: row.notes } : null; }
function revisionRecord(row: StoredRevision): MediaPackRevisionRecord { return { id: row.id, number: row.number, fingerprint: row.fingerprint, heroId: row.heroId, requirements: clone<MediaRequirements>(row.requirements), items: row.items.map((item) => ({ id: item.itemId, kind: item.kind as MediaKind, altText: item.altText, position: item.position, source: itemSource(item) })), actorName: row.actorName, createdAt: row.createdAt, heroReview: reviewRecord(proof(row)) }; }
function checks(row: MediaPackRevisionRecord) {
  const failures: string[] = [];
  if (!row.items.length) failures.push("Add gallery images before approving this pack.");
  if (!row.items.some((item) => item.kind === "scene" && item.source.kind === "scene")) failures.push("Include at least one approved scene image.");
  if (!row.heroId || row.items[0]?.id !== row.heroId) failures.push("Choose one hero image as the first gallery image.");
  if (row.items.some((item) => !item.altText.trim())) failures.push("Write meaningful alt text for every gallery image.");
  if ((row.requirements.framed || row.requirements.requireSizeGuide) && !row.items.some((item) => item.kind === "size-guide")) failures.push("Add the required size guide. Framed listings always require one.");
  if (row.requirements.requireContentsGuide && !row.items.some((item) => item.kind === "contents-guide")) failures.push("Add the required contents guide.");
  if (row.requirements.requireFrameGuide && !row.items.some((item) => item.kind === "frame-guide")) failures.push("Add the required frame guide.");
  const heroReviewed = Boolean(row.heroReview);
  if (row.requirements.personalised && !heroReviewed) failures.push("The owner must review this exact personalised hero as a finished example. Changing or replacing the hero needs a fresh review.");
  return { ready: failures.length === 0, failures, heroReviewed };
}
async function pack(transaction: Prisma.TransactionClient, workspaceId: string, id: string) { const row = await transaction.mediaPack.findFirst({ where: { id: mediaUuid(id, "media pack ID"), workspaceId }, include: packInclude }); if (!row) throw new WorkspaceAccessError(404, "Listing media pack not found."); return row; }
async function storedRevision(transaction: Prisma.TransactionClient, workspaceId: string, packId: string, number: number) { const row = await transaction.mediaPackRevision.findUnique({ where: { packId_number: { packId, number } }, include: revisionInclude }); if (!row || row.workspaceId !== workspaceId) throw new WorkspaceAccessError(404, "Media pack revision not found."); return row; }
async function versionRecord(transaction: Prisma.TransactionClient, row: Prisma.MediaPackVersionGetPayload<{ include: { revision: { select: { number: true } } } }>): Promise<MediaPackVersionRecord> { void transaction; if (mediaHash(row.manifest) !== row.manifestHash) throw new WorkspaceAccessError(503, "The retained approved gallery manifest failed its integrity check."); return { id: row.id, number: row.number, revision: row.revision.number, manifestHash: row.manifestHash, manifest: clone<MediaPackManifest>(row.manifest), actorName: row.actorName, createdAt: row.createdAt }; }
async function read(transaction: Prisma.TransactionClient, access: WorkspaceAccess, id: string): Promise<MediaPackDetail> {
  const row = await pack(transaction, access.id, id); const history = await transaction.mediaPackRevision.findMany({ where: { packId: id, workspaceId: access.id }, include: revisionInclude, orderBy: { number: "desc" } });
  const current = history.find((revision) => revision.number === row.currentRevision); if (!current) throw new WorkspaceAccessError(503, "The media pack is incomplete. Refresh before continuing.");
  const records = history.map(revisionRecord); const selected = records.find((revision) => revision.id === current.id)!;
  const versions = await transaction.mediaPackVersion.findMany({ where: { packId: id, workspaceId: access.id }, include: { revision: { select: { number: true } } }, orderBy: { number: "desc" } });
  const outputVersions: MediaPackVersionRecord[] = []; for (const version of versions) outputVersions.push(await versionRecord(transaction, version));
  return { access, pack: { id: row.id, listing: row.listing, destination: { shopId: row.shopId, shopName: row.shop.name, channel: "etsy" }, currentRevision: row.currentRevision, createdAt: row.createdAt, updatedAt: row.updatedAt }, current: selected, history: records, versions: outputVersions, checks: checks(selected), permissions: permissions(access) };
}
function current(expected: number, actual: number) { if (expected !== actual) throw new WorkspaceAccessError(409, `This media pack changed. Current revision: ${actual}. Refresh before saving or reviewing.`); }
async function validateItems(transaction: Prisma.TransactionClient, workspaceId: string, packId: string, value: unknown): Promise<MediaPackItemRecord[]> {
  if (!Array.isArray(value) || value.length > 20) throw new WorkspaceAccessError(400, "Use up to 20 gallery images. This is a local editor limit, not a marketplace limit.");
  const seen = new Set<string>(); const result: MediaPackItemRecord[] = [];
  for (const entry of value) {
    const input = mediaFields(entry, ["id", "kind", "altText", "source"]); const id = mediaUuid(input.id, "stable media item ID"); if (seen.has(id)) throw new WorkspaceAccessError(400, "Each gallery item needs its own stable ID."); seen.add(id);
    if (!MEDIA_KINDS.includes(input.kind as MediaKind)) throw new WorkspaceAccessError(400, "Choose a scene, detail, option or supporting guide image."); const kind = input.kind as MediaKind; const altText = mediaAlt(input.altText);
    const source = mediaFields(input.source, kind === "scene" ? ["kind", "sceneRevisionId"] : ["kind", "assetId"]); let record: MediaPackSource;
    if (kind === "scene") { if (source.kind !== "scene") throw new WorkspaceAccessError(400, "Scene gallery items require an approved PP-017 scene image."); const row = await transaction.sceneRevision.findFirst({ where: { id: mediaUuid(source.sceneRevisionId, "approved scene revision ID"), workspaceId }, include: sceneInclude }); if (!row) throw new WorkspaceAccessError(400, "Choose an approved scene in this workspace."); record = sceneSource(row); }
    else { if (source.kind !== "asset") throw new WorkspaceAccessError(400, "Details, options and supporting guides require a completed uploaded image."); const row = await transaction.mediaAsset.findFirst({ where: { id: mediaUuid(source.assetId, "uploaded media asset ID"), packId, workspaceId, status: "completed" } }); if (!row || !row.sha256 || !row.width || !row.height) throw new WorkspaceAccessError(400, "Choose a completed private image uploaded to this media pack."); record = { kind: "asset", assetId: row.id, checksum: row.sha256, filename: row.filename, contentType: row.contentType, byteSize: row.byteSize, width: row.width, height: row.height, label: row.filename }; }
    const identity = await transaction.mediaPackItem.findUnique({ where: { id } }); if (identity && (identity.packId !== packId || identity.workspaceId !== workspaceId)) throw new WorkspaceAccessError(400, "Choose stable item IDs belonging to this media pack.");
    result.push({ id, kind, altText, position: result.length + 1, source: record });
  }
  return result;
}
function fingerprint(heroId: string | null, requirements: MediaRequirements, items: MediaPackItemRecord[]) { return mediaHash({ heroId, requirements, items: items.map((item) => ({ id: item.id, kind: item.kind, altText: item.altText, position: item.position, sourceFingerprint: sourceFingerprint(item) })) }); }
async function addRevision(transaction: Prisma.TransactionClient, workspaceId: string, packId: string, number: number, heroId: string | null, requirements: MediaRequirements, items: MediaPackItemRecord[], inheritedHeroReviewId: string | null, actor: { id: string; name: string }, at: Date) {
  for (const item of items) { const existing = await transaction.mediaPackItem.findUnique({ where: { id: item.id } }); if (!existing) await transaction.mediaPackItem.create({ data: { id: item.id, packId, workspaceId, creatorId: actor.id, createdAt: at } }); }
  const revision = await transaction.mediaPackRevision.create({ data: { packId, workspaceId, number, heroId, requirements, fingerprint: fingerprint(heroId, requirements, items), inheritedHeroReviewId, actorId: actor.id, actorName: actor.name, createdAt: at } });
  for (const item of items) await transaction.mediaPackRevisionItem.create({ data: { revisionId: revision.id, packId, workspaceId, itemId: item.id, position: item.position, kind: item.kind, altText: item.altText, sceneRevisionId: item.source.kind === "scene" ? item.source.sceneRevisionId : null, assetId: item.source.kind === "asset" ? item.source.assetId : null, sourceChecksum: item.source.checksum } });
  return revision;
}

export function createMediaPackService(configuration: { database: PrismaClient; storage: ArtworkStorage; now?: () => Date }) {
  const { database, storage } = configuration; const clock = configuration.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server time is required."); return at; }
  return {
    async options(actor: WorkspaceActor, workspaceId: string, input: { listingId?: string; sceneRevisionId?: string } = {}): Promise<MediaPackOptions> {
      return withWorkspaceAccess(database, actor, workspaceId, "media:read", async (transaction, access) => {
        const listings = await transaction.listing.findMany({ where: { workspaceId }, select: { id: true, title: true, status: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100 });
        if (input.listingId && !listings.some((listing) => listing.id === input.listingId)) { const selected = await transaction.listing.findFirst({ where: { id: mediaText(input.listingId, "listing ID"), workspaceId }, select: { id: true, title: true, status: true } }); if (!selected) throw new WorkspaceAccessError(404, "Listing not found in this workspace."); listings.unshift(selected); }
        const shops = await transaction.shop.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 100 });
        const rows = await transaction.sceneRevision.findMany({ where: { workspaceId, decision: { decision: "approved" } }, include: sceneInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
        if (input.sceneRevisionId && !rows.some((scene) => scene.id === input.sceneRevisionId)) { const selected = await transaction.sceneRevision.findFirst({ where: { id: mediaUuid(input.sceneRevisionId, "scene revision ID"), workspaceId, decision: { decision: "approved" } }, include: sceneInclude }); if (!selected) throw new WorkspaceAccessError(400, "Choose an approved scene in this workspace."); rows.unshift(selected); }
        return { access, listings, shops, scenes: rows.map(sceneSource), permissions: permissions(access) };
      });
    },
    async list(actor: WorkspaceActor, workspaceId: string, input: { page?: number | string } = {}) {
      const page = mediaPage(input.page); return withWorkspaceAccess(database, actor, workspaceId, "media:read", async (transaction, access) => { const total = await transaction.mediaPack.count({ where: { workspaceId } }); const rows = await transaction.mediaPack.findMany({ where: { workspaceId }, include: { ...packInclude, versions: { orderBy: { number: "desc" }, take: 1, select: { number: true } } }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 20, skip: (page - 1) * 20 }); return { access, total, page, pageSize: 20, records: rows.map((row) => ({ id: row.id, listing: row.listing, destination: { shopId: row.shopId, shopName: row.shop.name, channel: "etsy" as const }, currentRevision: row.currentRevision, latestApprovedVersion: row.versions[0]?.number ?? null, updatedAt: row.updatedAt })), permissions: permissions(access) }; });
    },
    async get(actor: WorkspaceActor, workspaceId: string, id: string): Promise<MediaPackDetail> { return withWorkspaceAccess(database, actor, workspaceId, "media:read", (transaction, access) => read(transaction, access, id)); },
    async create(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<MediaPackDetail> {
      const input = mediaFields(value, ["requestKey", "listingId", "shopId", "channel", "sceneRevisionId"]); const listingId = mediaText(input.listingId, "Listing ID"); const shopId = mediaText(input.shopId, "Local shop ID"); const channel = mediaChannel(input.channel); const requestKey = input.requestKey === undefined ? randomUUID() : mediaUuid(input.requestKey, "media pack request key");
      return withWorkspaceAccess(database, actor, workspaceId, "media:edit", async (transaction, access) => {
        const listing = await transaction.listing.findFirst({ where: { id: listingId, workspaceId }, select: { id: true } }); const shop = await transaction.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true } }); if (!listing || !shop) throw new WorkspaceAccessError(400, "Choose a listing and local shop in this workspace.");
        const existing = await transaction.mediaPack.findUnique({ where: { workspaceId_listingId_shopId_channel: { workspaceId, listingId, shopId, channel } } }); if (existing) return read(transaction, access, existing.id);
        const requestFingerprint = mediaHash({ listingId, shopId, channel, sceneRevisionId: input.sceneRevisionId ?? null }); const priorRequest = await transaction.mediaPack.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } }); if (priorRequest) throw new WorkspaceAccessError(409, "This request key already belongs to another local media destination.");
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now(); const id = randomUUID();
        const row = await transaction.mediaPack.create({ data: { id, workspaceId, listingId, shopId, channel, requestKey, requestFingerprint, creatorId: person.id, creatorName: person.name, createdAt: at, updatedAt: at } });
        const items = input.sceneRevisionId === undefined ? [] : await validateItems(transaction, workspaceId, id, [{ id: randomUUID(), kind: "scene", altText: "", source: { kind: "scene", sceneRevisionId: input.sceneRevisionId } }]);
        await addRevision(transaction, workspaceId, id, 1, items[0]?.id ?? null, defaultMediaRequirements(), items, null, person, at); return read(transaction, access, row.id);
      });
    },
    async save(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<MediaPackDetail> {
      const input = mediaFields(value, ["revision", "heroId", "requirements", "items"]); const expected = mediaRevision(input.revision); const heroId = input.heroId === null ? null : mediaUuid(input.heroId, "hero item ID"); const requirements = mediaRequirements(input.requirements);
      return withWorkspaceAccess(database, actor, workspaceId, "media:edit", async (transaction, access) => {
        const row = await pack(transaction, workspaceId, id); const previous = await storedRevision(transaction, workspaceId, id, row.currentRevision); let items = await validateItems(transaction, workspaceId, id, input.items);
        if (heroId) { const hero = items.find((item) => item.id === heroId); if (!hero) throw new WorkspaceAccessError(400, "Choose a hero from this gallery, or clear it while the draft is incomplete."); items = [hero, ...items.filter((item) => item.id !== heroId)].map((item, index) => ({ ...item, position: index + 1 })); }
        const nextFingerprint = fingerprint(heroId, requirements, items); if (previous.fingerprint === nextFingerprint) return read(transaction, access, id); current(expected, row.currentRevision);
        const oldHero = previous.items.find((item) => item.itemId === previous.heroId); const newHero = items.find((item) => item.id === heroId); const oldRecord = oldHero ? { id: oldHero.itemId, kind: oldHero.kind as MediaKind, altText: oldHero.altText, position: oldHero.position, source: itemSource(oldHero) } : null;
        const inherited = oldRecord && newHero && previous.heroId === heroId && sourceFingerprint(oldRecord) === sourceFingerprint(newHero) ? proof(previous) : null;
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now(); await addRevision(transaction, workspaceId, id, row.currentRevision + 1, heroId, requirements, items, inherited?.id ?? null, person, at); await transaction.mediaPack.update({ where: { id }, data: { currentRevision: row.currentRevision + 1, updatedAt: at } }); return read(transaction, access, id);
      });
    },
    async reviewHero(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<MediaPackDetail> {
      const input = mediaFields(value, ["revision", "itemId", "sourceChecksum", "finishedExampleConfirmed", "notes"]); const expected = mediaRevision(input.revision); const itemId = mediaUuid(input.itemId, "hero item ID"); const checksum = mediaChecksum(input.sourceChecksum); const notes = mediaNotes(input.notes);
      if (input.finishedExampleConfirmed !== true) throw new WorkspaceAccessError(400, "Inspect the exact hero and confirm it shows a finished personalised example.");
      return withWorkspaceAccess(database, actor, workspaceId, "media:approve", async (transaction, access) => {
        const row = await pack(transaction, workspaceId, id); current(expected, row.currentRevision); const revision = await storedRevision(transaction, workspaceId, id, expected); const hero = revision.items.find((item) => item.itemId === itemId && itemId === revision.heroId);
        if (!hero || hero.sourceChecksum !== checksum) throw new WorkspaceAccessError(409, "Review the current selected hero and its exact source checksum.");
        const existing = proof(revision); if (existing) { if (existing.sourceChecksum !== checksum || existing.notes !== notes) throw new WorkspaceAccessError(409, "This hero already has a retained finished-example review."); return read(transaction, access, id); }
        const person = await getVerifiedWorkspaceActor(transaction, actor); const record = { id: hero.itemId, kind: hero.kind as MediaKind, altText: hero.altText, position: hero.position, source: itemSource(hero) };
        await transaction.mediaHeroReview.create({ data: { revisionId: revision.id, packId: id, workspaceId, itemId, sourceFingerprint: sourceFingerprint(record), sourceChecksum: checksum, finishedExampleConfirmed: true, notes, actorId: person.id, actorName: person.name, createdAt: now() } }); return read(transaction, access, id);
      });
    },
    async approve(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<MediaPackDetail> {
      const input = mediaFields(value, ["revision", "inspectedGallery"]); const expected = mediaRevision(input.revision); if (input.inspectedGallery !== true) throw new WorkspaceAccessError(400, "Inspect the exact ordered gallery, hero and image descriptions before approving.");
      return withWorkspaceAccess(database, actor, workspaceId, "media:approve", async (transaction, access) => {
        const row = await pack(transaction, workspaceId, id); const revision = await storedRevision(transaction, workspaceId, id, expected); const retained = await transaction.mediaPackVersion.findUnique({ where: { revisionId: revision.id } }); if (retained) return read(transaction, access, id); current(expected, row.currentRevision);
        const record = revisionRecord(revision); const checked = checks(record); if (!checked.ready) throw new WorkspaceAccessError(400, checked.failures.join(" "));
        const person = await getVerifiedWorkspaceActor(transaction, actor); const manifest: MediaPackManifest = { listing: { id: row.listingId, title: row.listing.title }, destination: { shopId: row.shopId, shopName: row.shop.name, channel: "etsy" }, heroId: record.heroId!, requirements: record.requirements, items: record.items, heroReview: record.heroReview };
        const previous = await transaction.mediaPackVersion.findFirst({ where: { packId: id, workspaceId }, orderBy: { number: "desc" }, select: { number: true } }); await transaction.mediaPackVersion.create({ data: { packId: id, workspaceId, number: (previous?.number ?? 0) + 1, revisionId: revision.id, heroReviewId: proof(revision)?.id ?? null, manifest: clone<Prisma.InputJsonObject>(manifest), manifestHash: mediaHash(manifest), actorId: person.id, actorName: person.name, createdAt: now() } }); return read(transaction, access, id);
      });
    },
    async lookup(actor: WorkspaceActor, workspaceId: string, listingId: string, value: unknown) {
      const input = mediaFields(value, ["shopId", "channel", "version"]); const shopId = mediaText(input.shopId, "Local shop ID"); const channel = mediaChannel(input.channel); const number = mediaRevision(typeof input.version === "string" && /^\d+$/u.test(input.version) ? Number(input.version) : input.version);
      return withWorkspaceAccess(database, actor, workspaceId, "media:read", async (transaction, access) => { const row = await transaction.mediaPack.findUnique({ where: { workspaceId_listingId_shopId_channel: { workspaceId, listingId: mediaText(listingId, "Listing ID"), shopId, channel } } }); if (!row) throw new WorkspaceAccessError(404, "Approved media destination not found."); const version = await transaction.mediaPackVersion.findUnique({ where: { packId_number: { packId: row.id, number } }, include: { revision: { select: { number: true } } } }); if (!version) throw new WorkspaceAccessError(404, "That exact approved media version does not exist for this listing and shop."); return { access, packId: row.id, version: await versionRecord(transaction, version) }; });
    },
    async download(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown) {
      const input = mediaFields(value, ["revision", "version", "itemId"]); if ((input.revision === undefined) === (input.version === undefined)) throw new WorkspaceAccessError(400, "Choose one exact draft revision or approved version."); const itemId = mediaUuid(input.itemId, "gallery item ID");
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "media:read", async (transaction) => { await pack(transaction, workspaceId, id); let revision: StoredRevision;
        if (input.version !== undefined) { const version = await transaction.mediaPackVersion.findUnique({ where: { packId_number: { packId: id, number: mediaRevision(input.version) } }, select: { revision: { select: { number: true } }, workspaceId: true } }); if (!version || version.workspaceId !== workspaceId) throw new WorkspaceAccessError(404, "Approved gallery version not found."); revision = await storedRevision(transaction, workspaceId, id, version.revision.number); }
        else revision = await storedRevision(transaction, workspaceId, id, mediaRevision(input.revision));
        const item = revision.items.find((item) => item.itemId === itemId); if (!item) throw new WorkspaceAccessError(404, "Gallery item not found in this exact revision."); const source = itemSource(item); return { source, objectKey: item.scene?.render.outputKey ?? item.asset!.objectKey }; });
      let bytes: Buffer; try { bytes = await storage.read(selected.objectKey, ARTWORK_MAX_BYTES); if (bytes.length !== selected.source.byteSize || createHash("sha256").update(bytes).digest("hex") !== selected.source.checksum) throw new Error(); } catch { throw new WorkspaceAccessError(503, "The exact private gallery image could not be verified. Retry its download later."); }
      await withWorkspaceAccess(database, actor, workspaceId, "media:read", async () => undefined); return { bytes, filename: selected.source.filename, contentType: selected.source.contentType, sha256: selected.source.checksum };
    },
  };
}
