import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { ARTWORK_MAX_BYTES, ARTWORK_MAX_PIXELS } from "../lib/artwork/config";
import { ArtworkImageError, validateArtworkImage } from "../lib/artwork/image";

test("PP-013 validates a transparent 7200 by 9000 PNG from its exact original master bytes", async () => {
  const original = await sharp({ create: { width: 7200, height: 9000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg width="200" height="200"><path d="M20 160V80L80 30h90v55H90v40h50v35H80v25H20z" fill="#d68b60"/></svg>'), left: 3500, top: 4300 }]).png({ compressionLevel: 9 }).toBuffer();
  const checksum = createHash("sha256").update(original).digest("hex");
  const inspected = await validateArtworkImage(original, "image/png");
  assert.deepEqual(inspected, { contentType: "image/png", width: 7200, height: 9000, byteSize: original.length, sha256: checksum, hasAlpha: true });
  assert.equal(createHash("sha256").update(original).digest("hex"), checksum, "Inspection cannot rewrite a master or strip its alpha channel.");
});

test("PP-013 verifies JPEG bytes and rejects forged MIME claims, incomplete images and unsupported formats", async () => {
  const jpeg = await sharp({ create: { width: 24, height: 30, channels: 3, background: "#cc8844" } }).jpeg().toBuffer();
  const png = await sharp({ create: { width: 24, height: 30, channels: 4, background: { r: 20, g: 30, b: 40, alpha: 0.4 } } }).png().toBuffer();
  const inspected = await validateArtworkImage(jpeg, "image/jpeg");
  assert.equal(inspected.contentType, "image/jpeg"); assert.equal(inspected.width, 24); assert.equal(inspected.height, 30); assert.equal(inspected.hasAlpha, false);
  await assert.rejects(validateArtworkImage(jpeg, "image/png"), ArtworkImageError);
  await assert.rejects(validateArtworkImage(png, "image/jpeg"), ArtworkImageError);
  for (const bytes of [Buffer.from("this is not a private image"), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from([255, 216, 255, 219]), png.subarray(0, 40), jpeg.subarray(0, Math.floor(jpeg.length / 2)), png.subarray(0, Math.floor(png.length / 2))]) {
    await assert.rejects(validateArtworkImage(bytes), ArtworkImageError);
  }
});

test("PP-013 bounds master byte and pixel limits independently of marketplace listing limits", async () => {
  assert.equal(ARTWORK_MAX_BYTES, 100 * 1024 * 1024);
  assert.ok(ARTWORK_MAX_PIXELS >= 7200 * 9000);
  await assert.rejects(validateArtworkImage(Buffer.alloc(ARTWORK_MAX_BYTES + 1)), ArtworkImageError);
  const oversized = await sharp({ create: { width: 10001, height: 10000, channels: 3, background: "white" } }).png({ compressionLevel: 9 }).toBuffer();
  await assert.rejects(validateArtworkImage(oversized, "image/png"), ArtworkImageError);
});
