import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import { createSceneService } from "../../lib/scenes/service";
import { approvedScenePrint, savedSceneTemplate, type SceneFixtureContext } from "./scene-fixtures";

// Build the entire retained-source chain. A fabricated SceneDecision row would
// miss the print approval, template, render and checksum guards PP-018 relies on.
export async function approvedMediaScenes(context: SceneFixtureContext) {
  const { database, store, actor, workspaceId, now } = context;
  const print = await approvedScenePrint(context);
  const first = await savedSceneTemplate(context, { name: "Hero nursery scene" });
  const second = await savedSceneTemplate(context, { name: "Second nursery scene", overlay: false });
  const service = createSceneService({ database, storage: store.storage, now });
  const scenes = [first, second].map((template) => ({ templateVersionId: template.version.id, assignments: template.version.openings.map((opening) => ({ openingId: opening.id, printApprovalId: print.approvalId! })) }));
  let batch = await service.queue(actor, workspaceId, { requestKey: randomUUID(), name: "Approved listing scenes", scenes });
  assert.equal((await createRenderWorker({ database, storage: store.storage, now }).runOnce({ concurrency: 1 })).completed, 1);
  assert.equal((await createRenderWorker({ database, storage: store.storage, now }).runOnce({ concurrency: 1 })).completed, 1);
  batch = await service.get(actor, workspaceId, batch.batch.id);
  for (const image of batch.images) {
    assert.equal(image.current.status, "completed"); assert.ok(image.current.result);
    await service.inspect(actor, workspaceId, batch.batch.id, image.id, { revision: 1, outputChecksum: image.current.result.sha256, fullImageReviewed: true });
    batch = await service.decide(actor, workspaceId, batch.batch.id, image.id, { revision: 1, outputChecksum: image.current.result.sha256, decision: "approved", inspectedOutput: true });
  }
  return { print, templates: [first, second], service, batch };
}

export function mediaGuideImage(kind: "size" | "personalisation" | "detail" = "size") {
  const color = kind === "size" ? "#f6eedc" : kind === "personalisation" ? "#efdce8" : "#dcedef";
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450"><rect width="600" height="450" fill="${color}"/><rect x="50" y="50" width="120" height="150" fill="#222222"/><rect x="200" y="50" width="160" height="200" fill="#777777"/><rect x="400" y="50" width="180" height="300" fill="#999999"/><path d="M20 420h560" stroke="#336699" stroke-width="12"/></svg>`)).png().toBuffer();
}
