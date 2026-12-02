import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { PrismaClient } from "../../generated/prisma/client";
import { createArtworkService } from "../../lib/artwork/service";
import { createMockupService } from "../../lib/mockups/service";
import type { MockupOpening } from "../../lib/mockups/geometry";
import { normalizePrintSettings, type PrintSettings } from "../../lib/prints/geometry";
import { createPrintService } from "../../lib/prints/service";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import type { WorkspaceActor } from "../../lib/workspaces/access";
import { hallwayOverlay, hallwayPhoto, opening } from "./mockup-fixtures";
import { renderFixtureStorage } from "./render-storage";

export type SceneFixtureContext = { database: PrismaClient; store: ReturnType<typeof renderFixtureStorage>; actor: WorkspaceActor; workspaceId: string; now?: () => Date };

// Actual PP-013 master → PP-015 worker → reviewed/approved immutable paper.
// A contrasting saved border and source-edge colours catch accidental recropping
// of the finished paper by the scene compositor.
export async function approvedScenePrint(context: SceneFixtureContext, options: { title?: string; background?: string; settings?: PrintSettings; approve?: boolean } = {}) {
  const { database, store, actor, workspaceId, now } = context;
  const title = options.title ?? "T-Rex nursery print";
  const bytes = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="600"><rect width="480" height="600" fill="${options.background ?? "#00ff00"}"/><rect width="45" height="600" fill="#ff0000"/><rect x="435" width="45" height="600" fill="#0000ff"/><rect x="120" y="290" width="240" height="20" fill="#222222"/></svg>`)).png().toBuffer();
  const artwork = createArtworkService({ database, storage: store.storage, now });
  const upload = await artwork.beginUpload(actor, workspaceId, { requestKey: randomUUID(), title, filename: title + ".png", contentType: "image/png", byteSize: bytes.length });
  store.upload(upload.upload.url, bytes);
  const version = await artwork.completeUpload(actor, workspaceId, upload.artworkId, { uploadId: upload.uploadId });
  const prints = createPrintService({ database, storage: store.storage, now });
  const settings = options.settings ?? normalizePrintSettings({ size: { family: "4:5", width: 1, height: 1.25, unit: "in", orientation: "portrait" }, mode: "fill", position: { x: 1, y: 0.5 }, border: { size: 0.1, unit: "in", color: "#FFFFFF" } });
  let detail = await prints.create(actor, workspaceId, { requestKey: randomUUID(), artworkId: upload.artworkId, versionId: version.id, settings, title });
  await prints.queue(actor, workspaceId, detail.preparation.id, { revision: 1, purpose: "preview", requestKey: randomUUID() });
  await prints.queue(actor, workspaceId, detail.preparation.id, { revision: 1, purpose: "full", requestKey: randomUUID() });
  const worked = await createRenderWorker({ database, storage: store.storage, now }).runOnce({ concurrency: 2 });
  assert.equal(worked.completed, 2);
  detail = await prints.get(actor, workspaceId, detail.preparation.id);
  assert.ok(detail.current.preview?.result); assert.ok(detail.current.full?.result);
  await prints.review(actor, workspaceId, detail.preparation.id, { revision: 1, previewChecksum: detail.current.preview.result.sha256, clippingConfirmed: true });
  if (options.approve !== false) detail = await prints.approve(actor, workspaceId, detail.preparation.id, { revision: 1, outputChecksum: detail.current.full.result.sha256, inspectedOutput: true });
  else detail = await prints.get(actor, workspaceId, detail.preparation.id);
  const full = await prints.download(actor, workspaceId, detail.preparation.id, { revision: 1, purpose: "full" });
  const render = await database.artworkRender.findUniqueOrThrow({ where: { id: detail.current.full!.renderId } });
  return { title, bytes, version, artworkId: upload.artworkId, detail, approvalId: detail.current.approval?.id ?? null, full, render, prints };
}

export function sceneOpenings(): MockupOpening[] {
  return [
    opening("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Left T-Rex frame", [{ x: 100, y: 70 }, { x: 340, y: 70 }, { x: 340, y: 370 }, { x: 100, y: 370 }]),
    opening("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "Right botanical frame", [{ x: 520, y: 100 }, { x: 760, y: 100 }, { x: 740, y: 440 }, { x: 500, y: 410 }]),
  ];
}

export async function savedSceneTemplate(context: SceneFixtureContext, options: { name?: string; openings?: MockupOpening[]; overlay?: boolean } = {}) {
  const { database, store, actor, workspaceId, now } = context;
  const service = createMockupService({ database, storage: store.storage, now });
  let detail = await service.create(actor, workspaceId, { requestKey: randomUUID(), name: options.name ?? "Two-frame hallway" });
  async function source(kind: "base" | "overlay", bytes: Buffer, baseAssetId?: string) {
    const prepared = await service.beginUpload(actor, workspaceId, detail.template.id, { requestKey: randomUUID(), kind, filename: kind + ".png", contentType: "image/png", byteSize: bytes.length, ...(baseAssetId ? { baseAssetId } : {}) });
    store.upload(prepared.upload.url, bytes);
    return service.completeUpload(actor, workspaceId, detail.template.id, { assetId: prepared.assetId });
  }
  const base = await source("base", await hallwayPhoto());
  const overlay = options.overlay === false ? null : await source("overlay", await hallwayOverlay(), base.id);
  detail = await service.saveDraft(actor, workspaceId, detail.template.id, { revision: detail.template.revision, name: detail.template.name, baseAssetId: base.id, overlayAssetId: overlay?.id ?? null, openings: options.openings ?? sceneOpenings() });
  detail = await service.testPlacement(actor, workspaceId, detail.template.id, { revision: detail.template.revision, requestKey: randomUUID() });
  assert.ok(detail.currentTest); assert.equal(detail.currentTest.status, "completed");
  detail = await service.saveVersion(actor, workspaceId, detail.template.id, { revision: detail.template.revision, testId: detail.currentTest.id });
  return { service, detail, version: detail.versions[0], base, overlay };
}
