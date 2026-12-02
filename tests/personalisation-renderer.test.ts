import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { normalizePersonalisationFields, validatePersonalisationText, type PersonalisationField } from "../lib/personalisation/text";
import { renderPersonalisationPreview } from "../lib/personalisation/renderer";
import { mockupSha } from "./helpers/mockup-fixtures";

const dimensions = { width: 600, height: 450 };
function field(changes: Partial<PersonalisationField> = {}): PersonalisationField { return { id: randomUUID(), label: "Child's name", bounds: { x: 40, y: 30, width: 520, height: 180 }, fontId: "geist", fontSize: 48, minFontSize: 24, color: "#000000", align: "center", maxLength: 40, multiline: true, required: true, overflow: "reject", lineHeight: 1.2, sampleText: "Élodie-Rose", ...changes }; }
const base = () => sharp({ create: { ...dimensions, channels: 3, background: "#ffffff" } }).png().toBuffer();
async function ink(bytes: Buffer) {
  const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true }); const points: { x: number; y: number }[] = [];
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) { const offset = (y * info.width + x) * info.channels; if (data[offset] < 220 && data[offset + 1] < 220 && data[offset + 2] < 220) points.push({ x, y }); }
  assert.ok(points.length); return { points, left: Math.min(...points.map((point) => point.x)), right: Math.max(...points.map((point) => point.x)), top: Math.min(...points.map((point) => point.y)), bottom: Math.max(...points.map((point) => point.y)) };
}

test("PP-019 counts NFC names by grapheme and normalises accents and line endings without an arbitrary fallback font", () => {
  const config = normalizePersonalisationFields([field({ maxLength: 11 })], dimensions)[0]; const result = validatePersonalisationText(config, "E\u0301lodie-Rose"); assert.equal(result.characterCount, 11); assert.equal(result.valid, true); assert.equal(result.text, "Élodie-Rose");
  const exceeded = validatePersonalisationText(config, "Élodie-Rose!!"); assert.equal(exceeded.valid, false); assert.ok(exceeded.errors.some((error) => error.code === "max-length"));
  const multiline = validatePersonalisationText(field(), "Élodie\r\nRose"); assert.equal(multiline.text, "Élodie\nRose"); assert.equal(multiline.valid, true);
  assert.throws(() => normalizePersonalisationFields([field({ fontId: "arbitrary-system-font" as PersonalisationField["fontId"] })], dimensions), /font/iu);
});

test("PP-019 required, single-line and control-character validation returns field-specific correction codes", () => {
  assert.ok(validatePersonalisationText(field(), "").errors.some((error) => error.code === "required")); assert.equal(validatePersonalisationText(field({ required: false }), "").valid, true);
  assert.ok(validatePersonalisationText(field({ multiline: false }), "Élodie\nRose").errors.some((error) => error.code === "multiline")); assert.ok(validatePersonalisationText(field(), "Élodie\u0000Rose").errors.some((error) => error.code === "control-characters"));
});

test("PP-019 pinned-font multiline accent previews align real glyph pixels inside the configured field", async () => {
  const original = await base(); const results: Awaited<ReturnType<typeof ink>>[] = [];
  for (const align of ["left", "center", "right"] as const) { const config = field({ align, sampleText: "Élodie-Rose\nNursery" }); const preview = await renderPersonalisationPreview({ base: original, fields: [config] }); assert.equal(preview.fits, true); assert.ok(preview.bytes); assert.equal(preview.sha256, mockupSha(preview.bytes)); assert.equal(preview.fields[0].valid, true); const pixels = await ink(preview.bytes); results.push(pixels); assert.ok(pixels.left >= config.bounds.x && pixels.right < config.bounds.x + config.bounds.width); assert.ok(pixels.top >= config.bounds.y && pixels.bottom < config.bounds.y + config.bounds.height); const occupiedRows = [...new Set(pixels.points.map((point) => point.y))]; assert.ok(occupiedRows.some((row, index) => index > 0 && row - occupiedRows[index - 1] > 5), "Two explicit lines must produce two separated groups of glyph rows."); }
  assert.ok(results[0].left < results[1].left && results[1].left < results[2].left); assert.ok(Math.abs((results[1].left + results[1].right) / 2 - 300) <= 3); assert.ok(Math.abs(results[0].right - results[0].left - (results[2].right - results[2].left)) <= 2); assert.equal(mockupSha(original), mockupSha(await base()));
  const accented = await renderPersonalisationPreview({ base: original, fields: [field({ sampleText: "Élodie-Rose" })] }); const plain = await renderPersonalisationPreview({ base: original, fields: [field({ sampleText: "Elodie-Rose" })] }); assert.ok(accented.bytes && plain.bytes); assert.notEqual(accented.sha256, plain.sha256, "The accent must be drawn using the bundled font rather than discarded.");
});

test("PP-019 a within-limit name that is too wide reports bounds overflow separately and emits no clipped image", async () => {
  const config = field({ bounds: { x: 40, y: 30, width: 80, height: 100 }, fontSize: 72, minFontSize: 24, maxLength: 30, sampleText: "WWWWWWWWWW" }); const result = await renderPersonalisationPreview({ base: await base(), fields: [config] }); assert.equal(result.fits, false); assert.equal(result.bytes, null); assert.ok(result.fields[0].errors.some((error) => error.code === "bounds-overflow")); assert.equal(result.fields[0].errors.some((error) => error.code === "max-length"), false); assert.equal(result.fields[0].characterCount, 10);
});

test("PP-019 shrink mode uses a bounded real measured font size and fails if the minimum still overflows", async () => {
  const config = field({ bounds: { x: 40, y: 30, width: 240, height: 100 }, fontSize: 72, minFontSize: 24, maxLength: 30, sampleText: "WWWWWW", overflow: "shrink" }); const fitted = await renderPersonalisationPreview({ base: await base(), fields: [config] }); assert.equal(fitted.fits, true); assert.ok(fitted.bytes); assert.equal(fitted.fields[0].shrunk, true); assert.ok(fitted.fields[0].fontSize >= 24 && fitted.fields[0].fontSize < 72); assert.ok(fitted.fields[0].measuredWidth <= 240); assert.ok(fitted.fields[0].measuredHeight <= 100);
  const impossible = await renderPersonalisationPreview({ base: await base(), fields: [{ ...config, bounds: { ...config.bounds, width: 30 }, minFontSize: 32, sampleText: "WWWWWWWWWWWWWWWWWWWW" }] }); assert.equal(impossible.fits, false); assert.equal(impossible.bytes, null); assert.ok(impossible.fields[0].fontSize >= 32); assert.ok(impossible.fields[0].errors.some((error) => error.code === "bounds-overflow"));
});

test("PP-019 multiline height is measured independently of width and optional empty text leaves every source pixel untouched", async () => {
  const original = await base(); const tooHigh = await renderPersonalisationPreview({ base: original, fields: [field({ bounds: { x: 40, y: 30, width: 520, height: 30 }, fontSize: 48, minFontSize: 48, sampleText: "Élodie\nRose" })] }); assert.equal(tooHigh.fits, false); assert.ok(tooHigh.fields[0].errors.some((error) => error.code === "bounds-overflow"));
  const empty = await renderPersonalisationPreview({ base: original, fields: [field({ required: false, sampleText: "" })] }); assert.equal(empty.fits, true); assert.ok(empty.bytes); assert.deepEqual(await sharp(empty.bytes).ensureAlpha().raw().toBuffer(), await sharp(original).ensureAlpha().raw().toBuffer());
});

test("PP-019 a character absent from the selected bundled font fails explicitly instead of substituting a machine-dependent glyph", async () => {
  const result = await renderPersonalisationPreview({ base: await base(), fields: [field({ sampleText: "漢" })] }); assert.equal(result.fits, false); assert.equal(result.bytes, null); assert.ok(result.fields[0].errors.some((error) => error.code === "unsupported-glyph"));
});

test("PP-019 concurrent expensive previews return a retryable busy result and a later retry reproduces the same image", async () => {
  const original = await base(); const fields = [field({ fontId: "geist-mono", sampleText: "IWim" })]; const running = renderPersonalisationPreview({ base: original, fields }); await assert.rejects(renderPersonalisationPreview({ base: original, fields }), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 503)); const completed = await running; assert.equal(completed.fits, true); assert.equal((await renderPersonalisationPreview({ base: original, fields })).sha256, completed.sha256); const proportional = await renderPersonalisationPreview({ base: original, fields: [{ ...fields[0], fontId: "geist" }] }); assert.notEqual(proportional.sha256, completed.sha256); assert.notEqual(proportional.fields[0].measuredWidth, completed.fields[0].measuredWidth, "The two packaged fonts must use their own outlines and advances.");
});
