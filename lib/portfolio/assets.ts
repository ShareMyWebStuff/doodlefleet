import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Prisma } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES, ARTWORK_MAX_PIXELS } from "@/lib/artwork/config";
import { missingArtworkRights, normalizeArtworkRights } from "@/lib/artwork/policy";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { PORTFOLIO_DISPLAY_MAX_BYTES, PORTFOLIO_DISPLAY_MAX_EDGE, type PortfolioArtworkReference, type PortfolioDisplay, type PortfolioSourceKind, type PortfolioSourceOption, type PortfolioSourceRef } from "./policy";

function canonical(value: unknown): unknown { if (value instanceof Date) return value.toISOString(); if (Array.isArray(value)) return value.map(canonical); if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)])); return value; }
export const portfolioAssetHash = (value: unknown) => createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
const bytesHash = (value: Buffer) => createHash("sha256").update(value).digest("hex");
const versionInclude = { artwork: { select: { title: true } }, rightsRevisions: { orderBy: { revision: "desc" as const }, take: 1 } };
type Version = Prisma.ArtworkVersionGetPayload<{ include: typeof versionInclude }>;
function artworkReference(row: Version): PortfolioArtworkReference {
  const rights = row.rightsRevisions[0];
  let missing = ["A completed rights record"];
  if (rights) { try { missing = missingArtworkRights(normalizeArtworkRights(rights.content)); } catch { missing = ["A valid rights record"]; } }
  return { versionId: row.id, artworkId: row.artworkId, number: row.number, sha256: row.sha256, rightsRevisionId: rights?.id ?? null, rightsRevision: rights?.revision ?? null, rightsFingerprint: rights ? portfolioAssetHash({ id: rights.id, revision: rights.revision, status: rights.status, content: rights.content }) : null, rightsStatus: rights?.status ?? "missing", rightsMissing: missing };
}
function rightsBlockers(references: PortfolioArtworkReference[]) { return references.flatMap((row) => row.rightsStatus !== "reviewed" || row.rightsMissing.length ? [`Master version ${row.number} (${row.versionId}) needs a complete, reviewed rights record before public use can be attested.`] : []); }
function sourceFingerprint(source: Omit<PortfolioSourceRef, "fingerprint">) { return portfolioAssetHash({ kind: source.kind, id: source.id, workspaceId: source.workspaceId, file: source.file, artworks: source.artworks, components: source.components }); }
export async function inspectPortfolioSource(tx: Prisma.TransactionClient, workspaceId: string, input: { kind: PortfolioSourceKind; id: string }): Promise<{ source: PortfolioSourceRef; blockers: string[] }> {
  const base = `/workspaces/${workspaceId}`;
  if (input.kind === "artwork") {
    const row = await tx.artworkVersion.findFirst({ where: { id: input.id, workspaceId }, include: versionInclude });
    if (!row) throw new WorkspaceAccessError(404, "Artwork version not found in this workspace.");
    if (!["image/png", "image/jpeg"].includes(row.contentType)) throw new WorkspaceAccessError(400, "Choose a PNG or JPEG artwork version.");
    const reference = artworkReference(row), content = { kind: "artwork" as const, id: row.id, workspaceId, title: `${row.artwork.title} / master version ${row.number}`, href: `${base}/artwork/${row.artworkId}#version-${row.id}`, file: { objectKey: row.objectKey, sha256: row.sha256, contentType: row.contentType as "image/png" | "image/jpeg", byteSize: row.byteSize, width: row.width, height: row.height }, artworks: [reference], components: [] };
    return { source: { ...content, fingerprint: sourceFingerprint(content) }, blockers: rightsBlockers([reference]) };
  }
  if (input.kind !== "scene") throw new WorkspaceAccessError(400, "Choose an exact artwork or approved scene version.");
  const row = await tx.sceneRevision.findFirst({ where: { id: input.id, workspaceId }, include: { render: true, decision: true, templateVersion: { include: { test: { include: { baseAsset: true, overlayAsset: true } } } }, assignments: { include: { printApproval: { include: { render: true, revision: { include: { inputVersion: { include: versionInclude } } } } } } } } });
  if (!row) throw new WorkspaceAccessError(404, "Scene image version not found in this workspace.");
  const render = row.render;
  if (row.decision?.decision !== "approved" || render.status !== "completed" || row.decision.outputChecksum !== render.outputSha256 || !render.outputSha256 || !render.outputByteSize || !render.outputWidth || !render.outputHeight || !render.outputContentType || !["image/png", "image/jpeg"].includes(render.outputContentType) || row.decision.settingsHash !== row.settingsHash) throw new WorkspaceAccessError(409, "Choose an approved, completed exact scene image version before preparing its public display copy.");
  const versions = [...new Map(row.assignments.map((assignment) => [assignment.printApproval.revision.inputVersion.id, assignment.printApproval.revision.inputVersion])).values()];
  if (!versions.length) throw new WorkspaceAccessError(409, "The scene has no pinned approved artwork assignments.");
  for (const assignment of row.assignments) if (assignment.printApproval.outputChecksum !== assignment.printApproval.render.outputSha256 || assignment.printApproval.render.status !== "completed") throw new WorkspaceAccessError(409, "A scene assignment no longer matches its exact approved print.");
  const artworks = versions.map(artworkReference).sort((a, b) => a.versionId.localeCompare(b.versionId));
  const template = row.templateVersion, test = template.test;
  const components = [
    { kind: "template_version", id: template.id, fingerprint: portfolioAssetHash({ id: template.id, openings: template.openings, testId: test.id, base: test.baseAssetId, overlay: test.overlayAssetId, previewSha256: test.sha256 }) },
    { kind: "room_photo", id: test.baseAsset.id, fingerprint: portfolioAssetHash({ id: test.baseAsset.id, sha256: test.baseAsset.sha256, width: test.baseAsset.width, height: test.baseAsset.height }) },
    ...(test.overlayAsset ? [{ kind: "room_overlay", id: test.overlayAsset.id, fingerprint: portfolioAssetHash({ id: test.overlayAsset.id, sha256: test.overlayAsset.sha256, width: test.overlayAsset.width, height: test.overlayAsset.height }) }] : []),
    { kind: "scene_decision", id: row.decision.id, fingerprint: portfolioAssetHash({ id: row.decision.id, checksum: row.decision.outputChecksum, settingsHash: row.decision.settingsHash }) },
  ];
  const content = { kind: "scene" as const, id: row.id, workspaceId, title: `${template.name} / scene version ${row.number}`, href: `${base}/scene-images/${row.batchId}/review/${row.id}`, file: { objectKey: render.outputKey, sha256: render.outputSha256, contentType: render.outputContentType as "image/png" | "image/jpeg", byteSize: render.outputByteSize, width: render.outputWidth, height: render.outputHeight }, artworks, components };
  return { source: { ...content, fingerprint: sourceFingerprint(content) }, blockers: rightsBlockers(artworks) };
}
export async function validatePortfolioSource(tx: Prisma.TransactionClient, workspaceId: string, source: PortfolioSourceRef): Promise<{ valid: boolean; blockers: string[] }> {
  if (source.workspaceId !== workspaceId) return { valid: false, blockers: ["The source version belongs to another workspace."] };
  try { const current = await inspectPortfolioSource(tx, workspaceId, { kind: source.kind, id: source.id }); const blockers = [...current.blockers]; if (current.source.fingerprint !== source.fingerprint) blockers.push("The exact source rights or approval records changed. Prepare a revised example and obtain fresh merchant review."); return { valid: blockers.length === 0, blockers }; }
  catch (error) { if (!(error instanceof WorkspaceAccessError)) throw error; return { valid: false, blockers: ["The exact source version or its approval is no longer available for this public example."] }; }
}
export async function portfolioSourceOptions(tx: Prisma.TransactionClient, workspaceId: string): Promise<PortfolioSourceOption[]> {
  const scenes = await tx.sceneRevision.findMany({ where: { workspaceId, decision: { is: { decision: "approved" } }, render: { status: "completed" } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: { id: true }, take: 100 });
  const artwork = await tx.artworkVersion.findMany({ where: { workspaceId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: { id: true }, take: 100 });
  const results: PortfolioSourceOption[] = [];
  for (const input of [...scenes.map((row) => ({ kind: "scene" as const, id: row.id })), ...artwork.map((row) => ({ kind: "artwork" as const, id: row.id }))]) { try { const { source, blockers } = await inspectPortfolioSource(tx, workspaceId, input); results.push({ kind: source.kind, id: source.id, title: source.title, href: source.href, width: source.file.width, height: source.file.height, blockers }); } catch (error) { if (!(error instanceof WorkspaceAccessError)) throw error; } }
  return results;
}
/** New bytes are an intentionally bounded display derivative. Sharp's default
 * metadata stripping removes EXIF, ICC, IPTC and comments; no original-byte URL
 * or presigned storage URL is ever a public portfolio result. */
export async function renderPortfolioDisplay(bytes: Buffer) {
  try { const rendered = await sharp(bytes, { failOn: "warning", limitInputPixels: ARTWORK_MAX_PIXELS }).rotate().toColourspace("srgb").resize({ width: PORTFOLIO_DISPLAY_MAX_EDGE, height: PORTFOLIO_DISPLAY_MAX_EDGE, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer({ resolveWithObject: true });
    if (!rendered.data.length || rendered.data.length > PORTFOLIO_DISPLAY_MAX_BYTES) throw new Error();
    return { bytes: rendered.data, sha256: bytesHash(rendered.data), width: rendered.info.width, height: rendered.info.height, byteSize: rendered.data.length, contentType: "image/png" as const };
  } catch { throw new WorkspaceAccessError(400, "The selected file could not produce a safe display image. Choose a supported image and retry; the private original is unchanged."); }
}
export async function preparePortfolioDisplay(storage: ArtworkStorage, source: PortfolioSourceRef, input: { workspaceId: string; versionId: string }): Promise<PortfolioDisplay> {
  if (source.workspaceId !== input.workspaceId || !/^[a-zA-Z0-9_-]+$/u.test(input.workspaceId) || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(input.versionId)) throw new WorkspaceAccessError(400, "Choose a valid scoped display version.");
  let bytes: Buffer;
  try { bytes = await storage.read(source.file.objectKey, ARTWORK_MAX_BYTES); } catch { throw new WorkspaceAccessError(503, "The private source file is unavailable. Retry without changing the current public example."); }
  if (bytes.length !== source.file.byteSize || bytesHash(bytes) !== source.file.sha256) throw new WorkspaceAccessError(503, "The retained private source failed its checksum check. The current public example is unchanged.");
  const result = await renderPortfolioDisplay(bytes), key = `portfolio-displays/${input.workspaceId}/${input.versionId}/${result.sha256}`;
  try { await storage.writeImmutable({ key, bytes: result.bytes, contentType: result.contentType }); }
  catch { try { const existing = await storage.read(key, PORTFOLIO_DISPLAY_MAX_BYTES); if (existing.length !== result.byteSize || bytesHash(existing) !== result.sha256) throw new Error(); } catch { throw new WorkspaceAccessError(503, "The display image could not be retained safely. Retry this exact version; the existing public example is unchanged."); } }
  return { key, sha256: result.sha256, contentType: result.contentType, byteSize: result.byteSize, width: result.width, height: result.height };
}
export async function readPortfolioDisplay(storage: ArtworkStorage, display: PortfolioDisplay): Promise<Buffer> {
  if (!/^portfolio-displays\/[A-Za-z0-9_-]+\/[a-f0-9-]{36}\/[a-f0-9]{64}$/u.test(display.key) || display.contentType !== "image/png" || !/^[a-f0-9]{64}$/u.test(display.sha256) || !Number.isSafeInteger(display.byteSize) || display.byteSize < 1 || display.byteSize > PORTFOLIO_DISPLAY_MAX_BYTES) throw new WorkspaceAccessError(404, "Display image unavailable.");
  try { const bytes = await storage.read(display.key, PORTFOLIO_DISPLAY_MAX_BYTES); if (bytes.length !== display.byteSize || bytesHash(bytes) !== display.sha256) throw new Error(); return bytes; } catch { throw new WorkspaceAccessError(404, "Display image unavailable."); }
}
