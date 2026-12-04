import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { PrintSettings } from "@/lib/prints/geometry";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { DigitalFilePackError, validateDigitalManifest, type ApprovedDigitalFile, type DigitalPackManifest, type DigitalManifestFile, type DigitalPackRevisionRecord, type ReleasedDigitalPack } from "./policy";

export const digitalJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
function canonical(value: unknown): unknown { if (Array.isArray(value)) return value.map(canonical); if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)])); return value; }
export function digitalHash(value: unknown) { return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex"); }
export const digitalRevisionInclude = { pack: true, files: true } as const;
export type StoredDigitalRevision = Prisma.DigitalFilePackRevisionGetPayload<{ include: typeof digitalRevisionInclude }>;
const approvalInclude = { render: true, revision: { include: { preparation: true, review: true } } } as const;

export async function digitalFilePacksAvailable(tx: Prisma.TransactionClient) {
  const result = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.digital_file_packs') IS NOT NULL AS present`;
  return result[0]?.present === true;
}
type ApprovedSourceRow = Prisma.PrintApprovalGetPayload<{ include: typeof approvalInclude }>;
function approvedSourceRecord(row: ApprovedSourceRow): ApprovedDigitalFile & { objectKey: string } {
  const { render, revision } = row, settings = revision.settings as unknown as PrintSettings;
  if (row.settingsHash !== revision.settingsHash || row.renderId !== render.id || render.status !== "completed" || !render.outputSha256 || row.outputChecksum !== render.outputSha256 || !render.outputByteSize || !render.outputWidth || !render.outputHeight || !render.outputKey || !["image/png", "image/jpeg"].includes(render.outputContentType ?? "") || revision.review?.id !== row.reviewId || revision.review.settingsHash !== row.settingsHash || !revision.review.clippingConfirmed) throw new DigitalFilePackError("printApprovalId", "This approved print no longer matches its exact completed output. Inspect the print preparation.", 409);
  const format = render.outputContentType === "image/png" ? "png" : "jpeg";
  const suffix = `-r${revision.number}.${format === "jpeg" ? "jpg" : "png"}`, filename = `${revision.title.replace(/[^A-Za-z0-9._-]/gu, "_").slice(0, 70 - suffix.length) || "print"}${suffix}`;
  return { printApprovalId: row.id, printRevisionId: revision.id, renderId: render.id, artworkVersionId: revision.inputVersionId, filename, format, contentType: render.outputContentType!, byteSize: render.outputByteSize, checksum: render.outputSha256, width: render.outputWidth, height: render.outputHeight, ratio: settings.size.family, size: { ...settings.size }, title: revision.title, printPreparationId: revision.preparationId, printRevision: revision.number, objectKey: render.outputKey };
}
export async function approvedDigitalFile(tx: Prisma.TransactionClient, workspaceId: string, approvalId: string): Promise<ApprovedDigitalFile & { objectKey: string }> {
  const row = await tx.printApproval.findFirst({ where: { id: approvalId, workspaceId }, include: approvalInclude });
  if (!row) throw new DigitalFilePackError("printApprovalId", "Choose an approved print file from this workspace.", 404);
  return approvedSourceRecord(row);
}
export async function approvedDigitalOptions(tx: Prisma.TransactionClient, workspaceId: string) {
  const rows = await tx.printApproval.findMany({ where: { workspaceId }, include: approvalInclude, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 200 });
  const options: ApprovedDigitalFile[] = [];
  for (const row of rows) {
    try { const { objectKey: privateKey, ...file } = approvedSourceRecord(row); void privateKey; options.push(file); }
    catch (error) { if (!(error instanceof DigitalFilePackError)) throw error; }
  }
  return options;
}
export function manifestRecord(row: StoredDigitalRevision): DigitalPackRevisionRecord {
  const manifest = row.manifest as unknown as DigitalPackManifest;
  if (manifest.schemaVersion !== 1 || manifest.listingId !== row.pack.listingId || manifest.shopId !== row.pack.shopId || manifest.channel !== row.pack.channel || digitalHash(manifest) !== row.fingerprint || !Array.isArray(manifest.files) || manifest.files.length !== row.files.length || manifest.files.some((file) => !row.files.some((item) => item.id === file.id && item.printApprovalId === file.printApprovalId && item.renderId === file.renderId && item.workspaceId === row.workspaceId))) throw new WorkspaceAccessError(503, "The saved digital file manifest failed its integrity check.");
  return { id: row.id, packId: row.packId, number: row.number, fingerprint: row.fingerprint, manifest, validation: validateDigitalManifest(manifest), status: row.releasedAt ? "released" : "draft", actorId: row.actorId, actorName: row.actorName, createdAt: row.createdAt, releasedAt: row.releasedAt, releaseActorId: row.releaseActorId, releaseActorName: row.releaseActorName };
}
export async function findDigitalRevision(tx: Prisma.TransactionClient, workspaceId: string, listingId: string, revisionId: string) {
  const row = await tx.digitalFilePackRevision.findFirst({ where: { id: revisionId, workspaceId, pack: { listingId } }, include: digitalRevisionInclude });
  if (!row) throw new WorkspaceAccessError(404, "Digital pack version not found in this workspace and listing.");
  manifestRecord(row);
  return row;
}
export async function resolveDigitalPackAtPurchase(tx: Prisma.TransactionClient, input: { workspaceId: string; listingId: string; shopId: string; channel: string; purchaseAt: Date }): Promise<ReleasedDigitalPack | null> {
  if (!Number.isFinite(input.purchaseAt.getTime())) throw new DigitalFilePackError("purchaseAt", "A valid purchase timestamp is required.");
  if (!await digitalFilePacksAvailable(tx)) return null;
  const row = await tx.digitalFilePackRevision.findFirst({ where: { workspaceId: input.workspaceId, pack: { listingId: input.listingId, shopId: input.shopId, channel: input.channel }, releasedAt: { lte: input.purchaseAt } }, orderBy: [{ releasedAt: "desc" }, { number: "desc" }, { id: "asc" }], include: digitalRevisionInclude });
  if (!row) return null;
  const record = manifestRecord(row);
  if (!record.releasedAt || !record.releaseActorId || !record.releaseActorName) throw new WorkspaceAccessError(503, "This digital release is missing its recorded authority.");
  return { ...record, releasedAt: record.releasedAt, releaseActorId: record.releaseActorId, releaseActorName: record.releaseActorName };
}
export async function privateDigitalManifestFile(tx: Prisma.TransactionClient, workspaceId: string, manifest: DigitalPackManifest, itemId: string) {
  const file = manifest.files.find((entry) => entry.id === itemId);
  if (!file) throw new WorkspaceAccessError(404, "This file is not in the exact digital pack version.");
  const source = await approvedDigitalFile(tx, workspaceId, file.printApprovalId);
  const expected = ["printRevisionId", "renderId", "artworkVersionId", "format", "contentType", "byteSize", "checksum", "width", "height", "ratio", "size"] as const;
  if (expected.some((field) => digitalHash(source[field]) !== digitalHash(file[field]))) throw new WorkspaceAccessError(503, "The exact digital file failed its retained source identity check.");
  return { objectKey: source.objectKey, filename: file.filename || source.filename, contentType: file.contentType, checksum: file.checksum, byteSize: file.byteSize };
}
export function digitalManifestFile(source: ApprovedDigitalFile, id: string, filename: string): DigitalManifestFile {
  return { id, printApprovalId: source.printApprovalId, printRevisionId: source.printRevisionId, renderId: source.renderId, artworkVersionId: source.artworkVersionId, filename, format: source.format, contentType: source.contentType, byteSize: source.byteSize, checksum: source.checksum, width: source.width, height: source.height, ratio: source.ratio, size: source.size };
}
