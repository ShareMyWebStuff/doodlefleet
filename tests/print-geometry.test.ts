import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { computePrintGeometry, createPrintRenderSettings, normalizePrintSettings } from "../lib/prints/geometry";
import { renderPrintArtwork } from "../lib/prints/renderer";
import { edgeMarkedMaster, printHash, printPixel } from "./helpers/print-fixtures";

function settings(family = "4:5", width = 8, height = 10, extra: Record<string, unknown> = {}) {
  return normalizePrintSettings({ size: { family, width, height, unit: "in", orientation: width <= height ? "portrait" : "landscape" }, mode: "fill", position: { x: 0.5, y: 0.5 }, border: { size: 0, unit: "in", color: "#ffffff" }, ...extra });
}

test("PP-015 original-pixel geometry centres a 2:3 crop and exposes the exact cut edges", () => {
  const portrait = settings("2:3", 6, 9);
  const geometry = computePrintGeometry({ width: 7200, height: 9000 }, portrait);
  assert.deepEqual(geometry.crop, { left: 600, top: 0, width: 6000, height: 9000 });
  assert.deepEqual(geometry.sourceRemaining, { width: 6000, height: 9000 });
  assert.deepEqual(geometry.outputPixels, { width: 1800, height: 2700 });
  assert.equal(geometry.effectivePpi.minimum, 1000); assert.equal(geometry.qualityPass, true);
  assert.equal(computePrintGeometry({ width: 7200, height: 9000 }, settings("2:3", 6, 9, { position: { x: 0, y: 0.5 } })).crop.left, 0);
  assert.equal(computePrintGeometry({ width: 7200, height: 9000 }, settings("2:3", 6, 9, { position: { x: 1, y: 0.5 } })).crop.left, 1200);
});

test("PP-015 physical units, ratio families, ISO sizes and orientation determine real output dimensions", () => {
  for (const [family, short, long] of [["2:3", 2, 3], ["3:4", 3, 4], ["4:5", 4, 5], ["11:14", 11, 14], ["5:7", 5, 7]] as const) {
    for (const landscape of [false, true]) {
      const geometry = computePrintGeometry({ width: 7200, height: 9000 }, settings(family, landscape ? long : short, landscape ? short : long));
      assert.deepEqual(geometry.outputPixels, { width: (landscape ? long : short) * 300, height: (landscape ? short : long) * 300 });
    }
  }
  const inch = computePrintGeometry({ width: 7200, height: 9000 }, settings());
  for (const [unit, width, height] of [["mm", 203.2, 254], ["cm", 20.32, 25.4]] as const) {
    const equivalent = computePrintGeometry({ width: 7200, height: 9000 }, settings("4:5", 8, 10, { size: { family: "4:5", width, height, unit, orientation: "portrait" } }));
    assert.deepEqual(equivalent.outputPixels, inch.outputPixels); assert.deepEqual(equivalent.crop, inch.crop);
  }
  for (const [family, width, height] of [["A0", 841, 1189], ["A1", 594, 841], ["A2", 420, 594], ["A3", 297, 420], ["A4", 210, 297], ["A5", 148, 210], ["A6", 105, 148], ["A7", 74, 105], ["A8", 52, 74], ["A9", 37, 52], ["A10", 26, 37]] as const) {
    for (const landscape of [false, true]) {
      const geometry = computePrintGeometry({ width: 7200, height: 9000 }, normalizePrintSettings({ size: { family, width: landscape ? height : width, height: landscape ? width : height, unit: "mm", orientation: landscape ? "landscape" : "portrait" }, mode: "fill" }));
      assert.deepEqual(geometry.outputPixels, { width: Math.round((landscape ? height : width) / 25.4 * 300), height: Math.round((landscape ? width : height) / 25.4 * 300) });
    }
  }
});

test("PP-015 effective source PPI is measured before enlargement and accounts for border and fitted artwork area", async () => {
  const low = computePrintGeometry({ width: 1200, height: 1500 }, settings("4:5", 16, 20));
  assert.deepEqual(low.outputPixels, { width: 4800, height: 6000 }); assert.equal(low.effectivePpi.minimum, 75); assert.equal(low.qualityPass, false); assert.ok(low.failures.length > 0);
  const tagged = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: "white" } }).withMetadata({ density: 1200 }).jpeg().toBuffer();
  const metadata = await sharp(tagged).metadata(); assert.equal(metadata.density, 1200);
  assert.equal(computePrintGeometry({ width: metadata.width!, height: metadata.height! }, settings("4:5", 16, 20)).effectivePpi.minimum, 75, "A high density tag must not invent missing source pixels.");
  const fractional = computePrintGeometry({ width: 2400, height: 3000 }, settings("4:5", 8.001, 10.00125));
  assert.deepEqual(fractional.outputPixels, { width: 2400, height: 3000 }); assert.equal(fractional.qualityPass, false, "Pixel rounding must not turn a physical source requirement below 300 PPI into a pass.");
  assert.ok(Math.abs(fractional.effectivePpi.minimum - 2400 / 8.001) < 1e-8); assert.equal(fractional.physicalArtworkInches.width, 8.001);
  const bordered = computePrintGeometry({ width: 2400, height: 3000 }, settings("4:5", 8, 10, { mode: "fit", border: { size: 1, unit: "in", color: "#ffffff" } }));
  assert.equal(bordered.physicalArtworkInches.width, 6); assert.equal(bordered.physicalArtworkInches.height, 7.5); assert.equal(bordered.effectivePpi.minimum, 400);
  assert.deepEqual(bordered.artworkOutputRect, { left: 300, top: 375, width: 1800, height: 2250 });
});

test("PP-015 protected text is checked against the cut rectangle and unsafe dimensions or rendering claims are rejected", () => {
  const crossed = computePrintGeometry({ width: 7200, height: 9000 }, settings("2:3", 6, 9, { protectedAreas: [{ x: 550, y: 1000, width: 100, height: 100, label: "Nursery title" }] }));
  assert.ok(crossed.trimIssues.some((issue) => issue.label === "Nursery title"));
  const safe = computePrintGeometry({ width: 7200, height: 9000 }, settings("2:3", 6, 9, { protectedAreas: [{ x: 700, y: 1000, width: 100, height: 100, label: "Nursery title" }] }));
  assert.equal(safe.trimIssues.length, 0);
  assert.equal(computePrintGeometry({ width: 7200, height: 9000 }, settings("2:3", 6, 9, { protectedAreas: [{ x: 100, y: 1000, width: 100, height: 100, label: "Removed title" }] })).trimIssues.length, 1);
  for (const invalid of [{ ppi: 0 }, { ppi: 1200 }, { position: { x: 1.1, y: 0.5 } }, { size: { family: "4:5", width: 0, height: 10, unit: "in", orientation: "portrait" } }, { border: { size: -1, unit: "in", color: "#ffffff" } }, { outputKey: "another/private/object" }]) assert.throws(() => normalizePrintSettings(invalid));
});

test("PP-015 a reviewed original-pixel crop produces matching preview/full edge markers and preserves the master", async () => {
  const master = await edgeMarkedMaster(); const originalHash = printHash(master); const chosen = settings("2:3", 6, 9);
  const proof = await renderPrintArtwork(master, createPrintRenderSettings({ width: 7200, height: 9000 }, chosen, "print-preview"));
  const full = await renderPrintArtwork(master, createPrintRenderSettings({ width: 7200, height: 9000 }, chosen, "print-full"));
  assert.equal(full.width, 1800); assert.equal(full.height, 2700); assert.ok(proof.width <= 1600 && proof.height <= 1600);
  for (const output of [proof, full]) {
    const left = await printPixel(output.bytes, 5, Math.floor(output.height / 2)); const right = await printPixel(output.bytes, output.width - 6, Math.floor(output.height / 2));
    assert.ok(left[0] < 20 && left[1] > 235 && left[2] < 20, "The retained left edge must be the green marker at original x=600.");
    assert.ok(right[0] < 20 && right[1] < 20 && right[2] > 235, "The retained right edge must be the blue marker before original x=6600.");
    const top = await printPixel(output.bytes, Math.floor(output.width / 2), 5); const bottom = await printPixel(output.bytes, Math.floor(output.width / 2), output.height - 6);
    assert.ok(top[0] > 235 && top[1] > 235 && top[2] < 20); assert.ok(bottom[0] < 20 && bottom[1] > 235 && bottom[2] > 235);
    assert.equal(printHash(output.bytes), output.sha256);
  }
  assert.equal(printHash(master), originalHash);
});

test("PP-015 an 8 by 10 inch print renders at 2400 by 3000 pixels and JPEG EXIF rotation cannot move the encoded-pixel crop", async () => {
  const master = await sharp({ create: { width: 720, height: 900, channels: 3, background: "#ffffff" } }).composite([{ input: Buffer.from('<svg width="90" height="900"><rect width="90" height="900" fill="#ff0000"/></svg>'), left: 0, top: 0 }]).withMetadata({ orientation: 6 }).jpeg({ quality: 100 }).toBuffer();
  assert.equal((await sharp(master).metadata()).orientation, 6);
  const chosen = settings("4:5", 8, 10, { format: "jpeg" });
  const output = await renderPrintArtwork(master, createPrintRenderSettings({ width: 720, height: 900 }, chosen, "print-full"));
  const metadata = await sharp(output.bytes).metadata(); assert.equal(metadata.width, 2400); assert.equal(metadata.height, 3000); assert.equal(metadata.format, "jpeg"); assert.notEqual(metadata.orientation, 6);
  const edge = await printPixel(output.bytes, 20, 1500); assert.ok(edge[0] > 220 && edge[1] < 40 && edge[2] < 40, "The encoded left edge must remain left; EXIF orientation must not rotate this print crop.");
});
