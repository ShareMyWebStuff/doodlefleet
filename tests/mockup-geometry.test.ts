import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { computeMockupCrop, normalizeMockupOpenings, suggestMockupRatio } from "../lib/mockups/geometry";
import { createMockupSample, inspectMockupSource, renderMockupPreview } from "../lib/mockups/renderer";
import { hallwayOpenings, hallwayOverlay, hallwayPhoto, mockupPixel, mockupSha, mockupTrexMaster, opening } from "./helpers/mockup-fixtures";

test("PP-016 validates named convex openings in original oriented pixels and retains explicit ratio overrides", () => {
  const source = { width: 1000, height: 600 }; const originals = hallwayOpenings();
  const normalized = normalizeMockupOpenings(originals, source);
  assert.equal(normalized.length, 3); assert.deepEqual(normalized[0].corners, originals[0].corners);
  assert.deepEqual(normalized[0].ratio, { family: "2:3", orientation: "portrait", overridden: true });
  assert.equal(normalized[1].placement.kind, "sample"); assert.equal(normalized[1].ratio.orientation, "landscape");
  const suggestion = suggestMockupRatio([{ x: 10, y: 10 }, { x: 210, y: 10 }, { x: 210, y: 310 }, { x: 10, y: 310 }]);
  assert.equal(suggestion.family, "2:3"); assert.equal(suggestion.orientation, "portrait"); assert.equal(suggestion.approximate, true);
  assert.deepEqual(normalizeMockupOpenings(JSON.parse(JSON.stringify(normalized)), source), normalized, "Browser viewport size must not affect saved source-pixel coordinates.");
});

test("PP-016 identifies crossed, coincident, outside and unusable openings before they can be saved", () => {
  const source = { width: 1000, height: 600 };
  const invalid = [
    [{ x: 100, y: 80 }, { x: 300, y: 500 }, { x: 300, y: 80 }, { x: 100, y: 500 }],
    [{ x: 100, y: 80 }, { x: 100, y: 80 }, { x: 300, y: 500 }, { x: 100, y: 500 }],
    [{ x: -1, y: 80 }, { x: 300, y: 80 }, { x: 300, y: 500 }, { x: 100, y: 500 }],
    [{ x: 100, y: 80 }, { x: 101, y: 80 }, { x: 101, y: 81 }, { x: 100, y: 81 }],
  ];
  for (const points of invalid) assert.throws(() => normalizeMockupOpenings([opening("11111111-1111-4111-8111-111111111111", "Affected hallway frame", points as ReturnType<typeof opening>["corners"])], source), /Affected hallway frame/u);
});

test("PP-016 rejects intersecting and contained openings while allowing independent hallway frames", () => {
  const source = { width: 1000, height: 600 }; const first = opening("11111111-1111-4111-8111-111111111111", "Main frame", [{ x: 100, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 500 }, { x: 100, y: 500 }]);
  const overlap = opening("22222222-2222-4222-8222-222222222222", "Overlapping frame", [{ x: 300, y: 150 }, { x: 600, y: 150 }, { x: 600, y: 550 }, { x: 300, y: 550 }]);
  const contained = opening("22222222-2222-4222-8222-222222222222", "Contained frame", [{ x: 150, y: 150 }, { x: 200, y: 150 }, { x: 200, y: 250 }, { x: 150, y: 250 }]);
  assert.throws(() => normalizeMockupOpenings([first, overlap], source), /Main frame|Overlapping frame/u);
  assert.throws(() => normalizeMockupOpenings([first, contained], source), /Main frame|Contained frame/u);
  assert.equal(normalizeMockupOpenings(hallwayOpenings(), source).length, 3);
});

test("PP-016 crops to the selected paper ratio before projecting and keeps crop offsets in source pixels", () => {
  const source = { width: 7200, height: 9000 }; const ratio = { family: "2:3" as const, orientation: "portrait" as const, overridden: true };
  assert.deepEqual(computeMockupCrop(source, ratio, { x: 0.5, y: 0.5 }), { left: 600, top: 0, width: 6000, height: 9000 });
  assert.deepEqual(computeMockupCrop(source, ratio, { x: 1, y: 0.5 }), { left: 1200, top: 0, width: 6000, height: 9000 });
  const landscape = computeMockupCrop(source, { family: "3:4", orientation: "landscape", overridden: true }, { x: 0.5, y: 0 });
  assert.equal(landscape.width, 7200); assert.equal(landscape.height, 5400); assert.equal(landscape.top, 0);
});

test("PP-016 validates orientation-applied base/overlay alignment and requires a genuinely transparent PNG overlay", async () => {
  const base = await sharp({ create: { width: 120, height: 80, channels: 3, background: "white" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const metadata = await inspectMockupSource(base, "base"); assert.equal(metadata.width, 80); assert.equal(metadata.height, 120); assert.equal(metadata.sha256, mockupSha(base));
  const overlay = await sharp({ create: { width: 80, height: 120, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  assert.equal((await inspectMockupSource(overlay, "overlay", metadata)).width, 80);
  const mismatch = await sharp({ create: { width: 120, height: 80, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  await assert.rejects(inspectMockupSource(mismatch, "overlay", metadata), /size|dimensions|align|80|120/iu);
  const opaque = await sharp({ create: { width: 80, height: 120, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
  await assert.rejects(inspectMockupSource(opaque, "overlay", metadata), /transparen/iu);
  await assert.rejects(inspectMockupSource(Buffer.from("pretend PNG"), "base"));
});

test("PP-016 uses a true perspective transform rather than an affine or bilinear frame shortcut", async () => {
  const base = await sharp({ create: { width: 600, height: 600, channels: 3, background: { r: 220, g: 220, b: 220 } } }).png().toBuffer();
  const art = await sharp(Buffer.from('<svg width="300" height="300" xmlns="http://www.w3.org/2000/svg"><rect width="300" height="300" fill="#00ff00"/><rect y="140" width="300" height="20" fill="#000000"/></svg>')).png().toBuffer();
  const frame = opening("11111111-1111-4111-8111-111111111111", "Angled test frame", [{ x: 100, y: 100 }, { x: 400, y: 100 }, { x: 350, y: 500 }, { x: 150, y: 500 }], { placement: { kind: "artwork", versionId: "44444444-4444-4444-8444-444444444444" } });
  const output = await renderMockupPreview({ base, openings: [frame], artworks: { "44444444-4444-4444-8444-444444444444": art } });
  const atProjectiveCentre = await mockupPixel(output.bytes, 250, 340); const atAffineCentre = await mockupPixel(output.bytes, 250, 300);
  assert.ok(atProjectiveCentre[0] < 10 && atProjectiveCentre[1] < 10 && atProjectiveCentre[2] < 10);
  assert.ok(atAffineCentre[1] > 240 && atAffineCentre[0] < 10);
  assert.deepEqual(await mockupPixel(output.bytes, 20, 20), [220, 220, 220, 255]);
});

test("PP-016 composites independent T-Rex/landscape placements below aligned overlay shadows and preserves original bytes", async () => {
  const base = await hallwayPhoto(); const overlay = await hallwayOverlay(); const art = await mockupTrexMaster(); const before = [mockupSha(base), mockupSha(overlay), mockupSha(art)];
  const openings = hallwayOpenings("55555555-5555-4555-8555-555555555555");
  const without = await renderMockupPreview({ base, openings, artworks: { "55555555-5555-4555-8555-555555555555": art } });
  const withOverlay = await renderMockupPreview({ base, overlay, openings, artworks: { "55555555-5555-4555-8555-555555555555": art } });
  const withoutShadow = await mockupPixel(without.bytes, 180, 200); const withShadow = await mockupPixel(withOverlay.bytes, 180, 200);
  assert.ok(withoutShadow[1] > 240 && withoutShadow[0] < 10); assert.ok(withShadow[1] > 110 && withShadow[1] < 140, "The black 50% shadow must remain above the placed artwork.");
  assert.deepEqual(await mockupPixel(withOverlay.bytes, 20, 20), [220, 220, 220, 255]);
  assert.notDeepEqual(await mockupPixel(withOverlay.bytes, 580, 200), [220, 220, 220, 255]);
  assert.equal(withOverlay.contentType, "image/png"); assert.equal(withOverlay.sha256, mockupSha(withOverlay.bytes));
  assert.deepEqual([mockupSha(base), mockupSha(overlay), mockupSha(art)], before);
  assert.deepEqual((await renderMockupPreview({ base, overlay, openings: JSON.parse(JSON.stringify(openings)), artworks: { "55555555-5555-4555-8555-555555555555": art } })).bytes, withOverlay.bytes, "A reopened version must reproduce its saved preview.");
  const portrait = await createMockupSample("portrait"); const landscape = await createMockupSample("landscape");
  const p = await sharp(portrait).metadata(); const l = await sharp(landscape).metadata(); assert.ok(p.height! > p.width!); assert.ok(l.width! > l.height!);
});

test("PP-016 bounds concurrent scene processing and allows a busy placement to be retried after the active render", async () => {
  const input = { base: await hallwayPhoto(), openings: hallwayOpenings(), artworks: {} };
  const first = renderMockupPreview(input);
  const busy = assert.rejects(renderMockupPreview(input), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 503));
  const [finished] = await Promise.all([first, busy]);
  assert.equal(finished.contentType, "image/png");
  assert.equal((await renderMockupPreview(input)).sha256, finished.sha256);
});
