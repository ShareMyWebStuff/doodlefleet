import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import { createArtworkService } from "../../lib/artwork/service";
import { renderFixtureStorage } from "./render-storage";
import type { TestDatabase } from "./database";

export async function restoreFixtures(database: TestDatabase) {
  const owner = await database.prisma.user.create({ data: { id: randomUUID(), email: `restore-owner-${randomUUID()}@example.test`, name: "Restore fixture merchant", emailVerified: true, role: "seller", banned: false } });
  const foreign = await database.prisma.user.create({ data: { id: randomUUID(), email: `restore-foreign-${randomUUID()}@example.test`, name: "Other restore fixture merchant", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, owner), otherWorkspace = await resolvePersonalWorkspace(database.prisma, foreign), store = renderFixtureStorage();
  const service = createArtworkService({ database: database.prisma, storage: store.storage });
  const originals: Buffer[] = [], versions: Awaited<ReturnType<typeof service.completeUpload>>[] = [];
  let artworkId = "";
  for (const color of [{ r: 61, g: 128, b: 72, alpha: 0.45 }, { r: 144, g: 83, b: 62, alpha: 0.6 }]) {
    const bytes = await sharp({ create: { width: 72, height: 90, channels: 4, background: color } }).png().toBuffer();
    const upload = await service.beginUpload(owner, workspace.id, { requestKey: randomUUID(), ...(artworkId ? { artworkId } : { title: "T-Rex immutable restore fixture" }), filename: `T-Rex-${versions.length + 1}.png`, contentType: "image/png", byteSize: bytes.length });
    store.upload(upload.upload.url, bytes); artworkId = upload.artworkId;
    versions.push(await service.completeUpload(owner, workspace.id, artworkId, { uploadId: upload.uploadId })); originals.push(bytes);
  }
  const otherBytes = await sharp({ create: { width: 30, height: 40, channels: 3, background: "blue" } }).png().toBuffer();
  const other = await service.beginUpload(foreign, otherWorkspace.id, { requestKey: randomUUID(), title: "Other merchant private original", filename: "Other.png", contentType: "image/png", byteSize: otherBytes.length });
  store.upload(other.upload.url, otherBytes); const otherVersion = await service.completeUpload(foreign, otherWorkspace.id, other.artworkId, { uploadId: other.uploadId });
  return { owner, foreign, workspace, otherWorkspace, store, artworkId, versions, originals, otherVersion, service };
}
