import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { normalizePreviewSettings } from "../lib/render-jobs/policy";
import { PREVIEW_RENDERER_VERSION, PreviewRenderError, renderArtworkPreview } from "../lib/render-jobs/renderer";

test("PP-014 preview renderer shrinks a transparent 7200 by 9000 master without modifying its original bytes", async () => {
  const master = await sharp({ create: { width: 7200, height: 9000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg width="400" height="400"><path d="M40 320V160L160 40h180v110H190v80h100v90H160v65H40z" fill="#ce8b60"/></svg>'), left: 3400, top: 4200 }]).png().toBuffer();
  const originalHash = createHash("sha256").update(master).digest("hex");
  const preview = await renderArtworkPreview(master, normalizePreviewSettings({ maxEdge: 1600 }));
  assert.equal(preview.contentType, "image/png"); assert.equal(preview.width, 1280); assert.equal(preview.height, 1600); assert.equal(preview.hasAlpha, true);
  assert.equal(preview.byteSize, preview.bytes.length); assert.equal(createHash("sha256").update(preview.bytes).digest("hex"), preview.sha256);
  const pixel = await sharp(preview.bytes).raw().toBuffer({ resolveWithObject: true }); assert.equal(pixel.info.channels, 4); assert.equal(pixel.data[3], 0, "Transparent master corners must stay transparent in its preview.");
  assert.equal(createHash("sha256").update(master).digest("hex"), originalHash);
  assert.match(PREVIEW_RENDERER_VERSION, /^preview-v\d+-sharp-.+-vips-.+/u);
});

test("PP-014 JPEG previews preserve aspect ratio, avoid enlargement and are deterministic for exact renderer settings", async () => {
  const master = await sharp({ create: { width: 1000, height: 500, channels: 3, background: "#cb8860" } }).jpeg().toBuffer();
  const settings = normalizePreviewSettings({ maxEdge: 512 });
  const first = await renderArtworkPreview(master, settings); const second = await renderArtworkPreview(master, settings);
  assert.equal(first.width, 512); assert.equal(first.height, 256); assert.equal(first.hasAlpha, false); assert.deepEqual(first.bytes, second.bytes); assert.equal(first.sha256, second.sha256);
  const small = await sharp({ create: { width: 40, height: 60, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.5 } } }).png().toBuffer();
  const preserved = await renderArtworkPreview(small, settings); assert.equal(preserved.width, 40); assert.equal(preserved.height, 60);
});

test("PP-014 preview settings reject unsupported processing and invalid masters fail with safe actionable errors", async () => {
  for (const value of [{ maxEdge: 20000 }, { format: "svg" }, { fit: "fill" }, { withoutEnlargement: false }, { outputKey: "another-workspace" }]) assert.throws(() => normalizePreviewSettings(value));
  await assert.rejects(renderArtworkPreview(Buffer.from("private invalid content that must not appear in errors"), normalizePreviewSettings()), (error: unknown) => { assert.ok(error instanceof PreviewRenderError); assert.doesNotMatch(String(error), /private invalid content/u); return true; });
});
