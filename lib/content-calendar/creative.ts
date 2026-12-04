import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Prisma } from "@/generated/prisma/client";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { mediaHash } from "@/lib/media-packs/policy";
import type { MediaPackManifest } from "@/lib/media-packs/service";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export const CONTENT_CREATIVE_MAX_EDGE = 2000;
export const CONTENT_CREATIVE_MAX_BYTES = 16 * 1024 * 1024;
export const CONTENT_CREATIVE_SOURCE_MAX_BYTES = 32 * 1024 * 1024;
export const CONTENT_CREATIVE_SOURCE_MAX_PIXELS = 40_000_000;
export const CONTENT_CREATIVE_RENDERER = "calendar-creative-v1-oriented-srgb-png";
export type ContentCreativeCrop = { left: number; top: number; width: number; height: number };
export type ContentCreativeSource = {
  workspaceId: string; listingId: string; listingTitle: string; shopId: string; shopName: string;
  packId: string; packVersionId: string; packVersion: number; manifestHash: string;
  itemId: string; kind: string; label: string; filename: string; altText: string;
  contentType: "image/png" | "image/jpeg"; byteSize: number; width: number; height: number; sha256: string;
  objectKey: string; sourceKind: "scene" | "asset"; sourceVersionId: string;
};
export type ContentCreativeOption = Omit<ContentCreativeSource, "workspaceId" | "objectKey">;
export type ContentCreativeOutput = {
  key: string; sha256: string; byteSize: number; width: number; height: number; contentType: "image/png";
  crop: ContentCreativeCrop; source: ContentCreativeSource; renderer: string;
};

const versionInclude = { pack: { select: { id: true, listingId: true, shopId: true, channel: true } }, revision: { include: { items: { include: { scene: { include: { render: true, decision: true } }, asset: true } } } } } as const;
type StoredCreativeVersion = Prisma.MediaPackVersionGetPayload<{ include: typeof versionInclude }>;

const checksum = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const uuid = (value: string) => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(value);
const validDimension = (value: number) => Number.isSafeInteger(value) && value >= 1 && value <= 100_000;

export function normalizeContentCrop(value: ContentCreativeCrop | null, width: number, height: number): ContentCreativeCrop {
  if (!validDimension(width) || !validDimension(height)) throw new WorkspaceAccessError(400, "The selected creative source needs verified pixel dimensions.");
  if (value === null) return { left: 0, top: 0, width, height };
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 4 || Object.keys(value).some((key) => !["left", "top", "width", "height"].includes(key)) || ![value.left, value.top, value.width, value.height].every(Number.isSafeInteger) || value.left < 0 || value.top < 0 || value.width < 1 || value.height < 1 || value.left + value.width > width || value.top + value.height > height) throw new WorkspaceAccessError(400, "The creative crop must use whole source-pixel coordinates inside the selected image.");
  return { left: value.left, top: value.top, width: value.width, height: value.height };
}

function sourceView(source: ContentCreativeSource): ContentCreativeOption {
  const { workspaceId: _workspaceId, objectKey: _objectKey, ...view } = source; void _workspaceId; void _objectKey;
  return view;
}

export async function inspectContentCreativeSource(tx: Prisma.TransactionClient, workspaceId: string, input: { listingId: string; shopId: string; packVersionId: string; itemId: string }): Promise<ContentCreativeSource> {
  if (!uuid(input.packVersionId) || !uuid(input.itemId)) throw new WorkspaceAccessError(400, "Choose an exact approved media-pack version and image.");
  const version = await tx.mediaPackVersion.findFirst({ where: { id: input.packVersionId, workspaceId, pack: { listingId: input.listingId, shopId: input.shopId } }, include: versionInclude });
  if (!version) throw new WorkspaceAccessError(404, "The approved media pack is not available for this workspace, listing and shop.");
  return sourceFromVersion(version, workspaceId, input);
}

function sourceFromVersion(version: StoredCreativeVersion, workspaceId: string, input: { listingId: string; shopId: string; packVersionId: string; itemId: string }): ContentCreativeSource {
  if (mediaHash(version.manifest) !== version.manifestHash) throw new WorkspaceAccessError(503, "The exact approved media manifest failed its integrity check.");
  const manifest = version.manifest as unknown as MediaPackManifest;
  if (!manifest || manifest.listing?.id !== input.listingId || manifest.destination?.shopId !== input.shopId || manifest.destination.channel !== version.pack.channel || !Array.isArray(manifest.items)) throw new WorkspaceAccessError(503, "The retained approved gallery does not match this listing destination.");
  const item = manifest.items.find((candidate) => candidate.id === input.itemId);
  if (!item) throw new WorkspaceAccessError(404, "Choose an image contained in this exact approved media-pack version.");
  const stored = version.revision.items.find((candidate) => candidate.itemId === input.itemId);
  const actual = stored?.scene?.render, asset = stored?.asset, source = item.source;
  if (!stored || stored.workspaceId !== workspaceId || stored.packId !== version.packId || !source || stored.sourceChecksum !== source.checksum || !/^[a-f0-9]{64}$/u.test(source.checksum) || !["image/png", "image/jpeg"].includes(source.contentType) || !Number.isSafeInteger(source.byteSize) || source.byteSize < 1 || source.byteSize > CONTENT_CREATIVE_SOURCE_MAX_BYTES || !validDimension(source.width) || !validDimension(source.height) || source.width * source.height > CONTENT_CREATIVE_SOURCE_MAX_PIXELS) throw new WorkspaceAccessError(400, "Choose a verified PNG or JPEG from the approved gallery, no larger than 32 MiB or 40 million pixels.");
  let objectKey: string | null = null, sourceVersionId: string;
  if (source.kind === "scene") {
    const scene = stored.scene, decision = scene?.decision;
    if (!scene || !actual || scene.id !== source.sceneRevisionId || decision?.decision !== "approved" || decision.outputChecksum !== source.checksum || decision.settingsHash !== scene.settingsHash || actual.status !== "completed" || actual.outputSha256 !== source.checksum || actual.outputByteSize !== source.byteSize || actual.outputContentType !== source.contentType || actual.outputWidth !== source.width || actual.outputHeight !== source.height) throw new WorkspaceAccessError(409, "This exact gallery scene no longer has matching completed output and approval evidence.");
    objectKey = actual.outputKey; sourceVersionId = scene.id;
  } else if (source.kind === "asset") {
    if (!asset || asset.id !== source.assetId || asset.workspaceId !== workspaceId || asset.packId !== version.packId || asset.status !== "completed" || asset.sha256 !== source.checksum || asset.byteSize !== source.byteSize || asset.contentType !== source.contentType || asset.width !== source.width || asset.height !== source.height) throw new WorkspaceAccessError(409, "This exact approved gallery image is incomplete or no longer matches its retained version.");
    objectKey = asset.objectKey; sourceVersionId = asset.id;
  } else throw new WorkspaceAccessError(400, "Choose a supported static image from the approved gallery.");
  if (!objectKey) throw new WorkspaceAccessError(503, "The selected approved image has no retrievable private file.");
  return { workspaceId, listingId: input.listingId, listingTitle: manifest.listing.title, shopId: input.shopId, shopName: manifest.destination.shopName, packId: version.packId, packVersionId: version.id, packVersion: version.number, manifestHash: version.manifestHash, itemId: item.id, kind: item.kind, label: source.label, filename: source.filename, altText: item.altText, contentType: source.contentType as "image/png" | "image/jpeg", byteSize: source.byteSize, width: source.width, height: source.height, sha256: source.checksum, objectKey, sourceKind: source.kind, sourceVersionId };
}

export async function contentCreativeOptions(tx: Prisma.TransactionClient, workspaceId: string, input: { listingId?: string; shopId?: string } = {}): Promise<ContentCreativeOption[]> {
  const versions = await tx.mediaPackVersion.findMany({ where: { workspaceId, pack: { ...(input.listingId ? { listingId: input.listingId } : {}), ...(input.shopId ? { shopId: input.shopId } : {}) } }, include: versionInclude, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 100 });
  const result: ContentCreativeOption[] = [];
  for (const version of versions) {
    const manifest = version.manifest as unknown as MediaPackManifest;
    if (!manifest || !Array.isArray(manifest.items)) continue;
    for (const item of manifest.items.slice(0, 50)) {
      if (result.length >= 200) return result;
      try { result.push(sourceView(sourceFromVersion(version, workspaceId, { listingId: version.pack.listingId, shopId: version.pack.shopId, packVersionId: version.id, itemId: item.id }))); }
      catch (error) { if (!(error instanceof WorkspaceAccessError)) throw error; }
    }
  }
  return result;
}

export async function renderContentCreative(bytes: Buffer, crop: ContentCreativeCrop | null) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > CONTENT_CREATIVE_SOURCE_MAX_BYTES) throw new WorkspaceAccessError(400, "Choose a complete approved PNG or JPEG no larger than 32 MiB.");
  try {
    const pipeline = sharp(bytes, { failOn: "warning", limitInputPixels: CONTENT_CREATIVE_SOURCE_MAX_PIXELS });
    const metadata = await pipeline.metadata();
    if (!["png", "jpeg"].includes(metadata.format ?? "") || !metadata.width || !metadata.height || (metadata.pages ?? 1) !== 1) throw new Error();
    const rotated = [5, 6, 7, 8].includes(metadata.orientation ?? 1);
    const sourceWidth = rotated ? metadata.height : metadata.width, sourceHeight = rotated ? metadata.width : metadata.height;
    const exactCrop = normalizeContentCrop(crop, sourceWidth, sourceHeight);
    const result = await pipeline.rotate().extract(exactCrop).toColourspace("srgb").resize({ width: CONTENT_CREATIVE_MAX_EDGE, height: CONTENT_CREATIVE_MAX_EDGE, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 6, adaptiveFiltering: true }).toBuffer({ resolveWithObject: true });
    if (!result.data.length || result.data.length > CONTENT_CREATIVE_MAX_BYTES) throw new Error();
    return { bytes: result.data, sha256: checksum(result.data), contentType: "image/png" as const, byteSize: result.data.length, width: result.info.width, height: result.info.height, crop: exactCrop, sourceWidth, sourceHeight };
  } catch (error) {
    if (error instanceof WorkspaceAccessError) throw error;
    throw new WorkspaceAccessError(400, "The selected static image could not produce this crop. Choose a valid PNG/JPEG and crop inside its original pixels; the approved source is unchanged.");
  }
}

export async function prepareContentCreative(storage: ArtworkStorage, source: ContentCreativeSource, input: { workspaceId: string; revisionId?: string; crop: ContentCreativeCrop | null }): Promise<ContentCreativeOutput> {
  if (input.workspaceId !== source.workspaceId || !/^[A-Za-z0-9_-]{1,200}$/u.test(input.workspaceId)) throw new WorkspaceAccessError(400, "Choose a creative source in this workspace.");
  const crop = normalizeContentCrop(input.crop, source.width, source.height);
  let bytes: Buffer;
  try { bytes = await storage.read(source.objectKey, CONTENT_CREATIVE_SOURCE_MAX_BYTES); }
  catch { throw new WorkspaceAccessError(503, "The approved creative source is unavailable. Retry without replacing the existing entry."); }
  if (bytes.length !== source.byteSize || checksum(bytes) !== source.sha256) throw new WorkspaceAccessError(503, "The exact approved creative source failed its checksum check. The existing entry is unchanged.");
  const result = await renderContentCreative(bytes, crop);
  if (result.sourceWidth !== source.width || result.sourceHeight !== source.height) throw new WorkspaceAccessError(503, "The approved creative source dimensions do not match its exact stored bytes.");
  const identity = mediaHash({ workspaceId: input.workspaceId, source: { packVersionId: source.packVersionId, manifestHash: source.manifestHash, itemId: source.itemId, sha256: source.sha256 }, crop, renderer: CONTENT_CREATIVE_RENDERER, maxEdge: CONTENT_CREATIVE_MAX_EDGE });
  const key = `content-calendar-creatives/${input.workspaceId}/${identity}/${result.sha256}`;
  try { await storage.writeImmutable({ key, bytes: result.bytes, contentType: result.contentType }); }
  catch { try { const retained = await storage.read(key, CONTENT_CREATIVE_MAX_BYTES); if (retained.length !== result.byteSize || checksum(retained) !== result.sha256) throw new Error(); } catch { throw new WorkspaceAccessError(503, "The creative could not be retained safely. Retry this exact crop; earlier creative versions remain available."); } }
  const retained = await storage.read(key, CONTENT_CREATIVE_MAX_BYTES).catch(() => null);
  if (!retained || retained.length !== result.byteSize || checksum(retained) !== result.sha256) throw new WorkspaceAccessError(503, "The retained creative could not be verified. Retry this exact crop without replacing the existing entry.");
  return { key, sha256: result.sha256, contentType: result.contentType, byteSize: result.byteSize, width: result.width, height: result.height, crop, source, renderer: CONTENT_CREATIVE_RENDERER };
}

export async function readContentCreative(storage: ArtworkStorage, output: ContentCreativeOutput): Promise<Buffer> {
  if (!output || output.contentType !== "image/png" || !/^content-calendar-creatives\/[A-Za-z0-9_-]+\/[a-f0-9]{64}\/[a-f0-9]{64}$/u.test(output.key) || !/^[a-f0-9]{64}$/u.test(output.sha256) || !Number.isSafeInteger(output.byteSize) || output.byteSize < 1 || output.byteSize > CONTENT_CREATIVE_MAX_BYTES) throw new WorkspaceAccessError(404, "This exact private creative is unavailable.");
  try { const bytes = await storage.read(output.key, CONTENT_CREATIVE_MAX_BYTES); if (bytes.length !== output.byteSize || checksum(bytes) !== output.sha256) throw new Error(); return bytes; }
  catch { throw new WorkspaceAccessError(503, "This exact private creative failed its integrity check. Retry later; other entry versions are unchanged."); }
}

export function contentCreativeView(output: ContentCreativeOutput, workspaceId: string, entryId: string, revisionNumber: number) {
  return { source: sourceView(output.source), crop: output.crop, sha256: output.sha256, byteSize: output.byteSize, width: output.width, height: output.height, contentType: output.contentType, renderer: output.renderer, href: `/api/workspaces/${encodeURIComponent(workspaceId)}/content-calendar/entries/${encodeURIComponent(entryId)}/revisions/${revisionNumber}/creative` };
}
