import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { applyMockupHomography, transformSquareToQuad } from "../lib/mockups/geometry";
import { renderSceneArtwork } from "../lib/scenes/renderer";
import { compatibleSceneRatio, createSceneRenderSettings, normalizeSceneRenderSettings } from "../lib/scenes/settings";
import { hallwayPhoto, hallwayOverlay, mockupPixel, mockupSha, opening } from "./helpers/mockup-fixtures";
import { sceneOpenings } from "./helpers/scene-fixtures";

test("PP-017 scene identity pins the saved template and every approved paper while rejecting duplicate or unsupported assignments", () => {
  const id = randomUUID(); const assignments = sceneOpenings().map((opening) => ({ openingId: opening.id, printApprovalId: randomUUID() })); const settings = createSceneRenderSettings(id, assignments);
  assert.equal(settings.kind, "scene"); assert.equal(settings.maxEdge, 2400); assert.deepEqual(settings.assignments, assignments); assert.equal(settings.templateVersionId, id); assert.deepEqual(normalizeSceneRenderSettings(JSON.parse(JSON.stringify(settings))), settings);
  assert.throws(() => normalizeSceneRenderSettings({ ...settings, maxEdge: 10000 })); assert.throws(() => normalizeSceneRenderSettings({ ...settings, masterVersionId: randomUUID() })); assert.throws(() => normalizeSceneRenderSettings({ ...settings, assignments: [assignments[0], assignments[0]] })); assert.throws(() => normalizeSceneRenderSettings({ ...settings, assignments: [] }));
});

test("PP-017 paper matching allows integer A-series rounding but rejects another ratio, orientation, invalid dimensions or a stretch", () => {
  assert.equal(compatibleSceneRatio({ width: 2480, height: 3508 }, { family: "ISO-A", orientation: "portrait" }), true);
  assert.equal(compatibleSceneRatio({ width: 3000, height: 2400 }, { family: "4:5", orientation: "landscape" }), true);
  assert.equal(compatibleSceneRatio({ width: 2400, height: 3000 }, { family: "4:5", orientation: "landscape" }), false);
  assert.equal(compatibleSceneRatio({ width: 2400, height: 3000 }, { family: "2:3", orientation: "portrait" }), false);
  assert.equal(compatibleSceneRatio({ width: 2420, height: 3000 }, { family: "4:5", orientation: "portrait" }), false);
  assert.equal(compatibleSceneRatio({ width: 0, height: 3000 }, { family: "4:5", orientation: "portrait" }), false);
});

async function paper(color = "#00ff00") {
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="300"><rect width="240" height="300" fill="#ffffff"/><rect x="24" y="30" width="192" height="240" fill="${color}"/><rect x="24" y="30" width="12" height="240" fill="#ff0000"/><rect x="204" y="30" width="12" height="240" fill="#0000ff"/><rect x="60" y="145" width="120" height="10" fill="#222222"/></svg>`)).png().toBuffer();
}

test("PP-017 maps the entire approved paper through perspective without applying the template's old crop and composites its overlay last", async () => {
  const openings = sceneOpenings(); openings[0].crop = { x: 1, y: 0 }; openings[1].crop = { x: 0, y: 1 }; const base = await hallwayPhoto(); const overlay = await hallwayOverlay(); const firstPaper = await paper(); const secondPaper = await paper("#ff00ff"); const papers = { [openings[0].id]: firstPaper, [openings[1].id]: secondPaper };
  const result = await renderSceneArtwork({ base, overlay, openings, papers }); assert.equal(result.width, 1000); assert.equal(result.height, 600); assert.equal(result.sha256, mockupSha(result.bytes));
  assert.deepEqual(await mockupPixel(result.bytes, 110, 100), [255, 255, 255, 255]); assert.deepEqual(await mockupPixel(result.bytes, 130, 150), [255, 0, 0, 255]); assert.deepEqual(await mockupPixel(result.bytes, 310, 150), [0, 0, 255, 255]); assert.deepEqual(await mockupPixel(result.bytes, 220, 150), [0, 255, 0, 255]); assert.deepEqual(await mockupPixel(result.bytes, 220, 200), [0, 127, 0, 255]);
  const mapped = applyMockupHomography(transformSquareToQuad(openings[1].corners), 0.5, 0.35); const color = await mockupPixel(result.bytes, Math.round(mapped.x), Math.round(mapped.y)); assert.deepEqual(color, [255, 0, 255, 255]); assert.deepEqual(await mockupPixel(result.bytes, 20, 20), [220, 220, 220, 255]);
  const canonical = sceneOpenings(); assert.equal(mockupSha((await renderSceneArtwork({ base, overlay, openings: canonical, papers })).bytes), result.sha256, "Scene placement must use the full approved print, including its border; template test-placement crops cannot affect it.");
  assert.equal(mockupSha(base), mockupSha(await hallwayPhoto())); assert.equal(mockupSha(firstPaper), mockupSha(await paper()));
});

test("PP-017 scene rendering fails instead of stretching a mismatched prepared paper or silently filling a missing opening", async () => {
  const openings = sceneOpenings(); const base = await hallwayPhoto(); const valid = await paper(); const mismatch = await sharp({ create: { width: 200, height: 300, channels: 3, background: "white" } }).png().toBuffer();
  await assert.rejects(renderSceneArtwork({ base, openings, papers: { [openings[0].id]: valid } }), /Right botanical frame/u);
  await assert.rejects(renderSceneArtwork({ base, openings: [openings[0]], papers: { [openings[0].id]: mismatch } }), /Left T-Rex frame.*ratio/iu);
  const landscape = opening("landscape", "Landscape paper", [{ x: 100, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 340 }, { x: 100, y: 340 }], { ratio: { family: "4:5", orientation: "landscape", overridden: true } });
  const landscapePaper = await sharp(valid).rotate(90).png().toBuffer(); const result = await renderSceneArtwork({ base, openings: [landscape], papers: { landscape: landscapePaper } }); assert.equal(result.width, 1000);
});
