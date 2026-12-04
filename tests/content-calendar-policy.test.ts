import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { normalizeContentCrop, renderContentCreative, CONTENT_CREATIVE_MAX_EDGE } from "../lib/content-calendar/creative";
import { normalizePlannedTime, validateOffer } from "../lib/content-calendar/time";

test("PP051 source-pixel crops preserve independent compositions, transparency and original image bytes", async () => {
  const width = 120, height = 90, pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const at = (y * width + x) * 4; pixels[at] = x * 2; pixels[at + 1] = y * 2; pixels[at + 2] = 127; pixels[at + 3] = x < 20 ? 64 : 255; }
  const original = await sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer(), retained = Buffer.from(original);
  const pin = await renderContentCreative(original, { left: 0, top: 0, width: 60, height: 90 }), post = await renderContentCreative(original, { left: 30, top: 0, width: 90, height: 90 });
  assert.deepEqual([pin.width, pin.height], [60, 90]); assert.deepEqual([post.width, post.height], [90, 90]); assert.notEqual(pin.sha256, post.sha256);
  const rendered = await sharp(pin.bytes).raw().toBuffer({ resolveWithObject: true }); assert.equal(rendered.info.channels, 4); assert.equal(rendered.data[3], 64);
  assert.deepEqual(original, retained); assert.deepEqual((await renderContentCreative(original, pin.crop)).bytes, pin.bytes);
});

test("PP051 rejects ambiguous or out-of-source crops and bounds the retained preview without upscaling", async () => {
  assert.throws(() => normalizeContentCrop({ left: -1, top: 0, width: 10, height: 10 }, 120, 90));
  assert.throws(() => normalizeContentCrop({ left: 1.5, top: 0, width: 10, height: 10 }, 120, 90));
  assert.throws(() => normalizeContentCrop({ left: 100, top: 0, width: 21, height: 10 }, 120, 90));
  assert.throws(() => normalizeContentCrop({ left: 0, top: 0, width: 0, height: 10 }, 120, 90));
  const large = await sharp({ create: { width: 3000, height: 1500, channels: 4, background: "#377C78" } }).png().toBuffer(), result = await renderContentCreative(large, null);
  assert.deepEqual([result.width, result.height], [CONTENT_CREATIVE_MAX_EDGE, CONTENT_CREATIVE_MAX_EDGE / 2]);
  await assert.rejects(renderContentCreative(Buffer.from("This is not an image"), null));
});

test("PP051 planned local times reuse named-zone DST disambiguation and leave incomplete dates as drafts", () => {
  assert.equal(normalizePlannedTime({ localDate: "2030-12-08", localTime: "", timeZone: "Europe/London" }), null);
  const winter = normalizePlannedTime({ localDate: "2030-12-08", localTime: "09:00", timeZone: "Europe/London" }); assert.equal(winter?.instant.toISOString(), "2030-12-08T09:00:00.000Z");
  assert.throws(() => normalizePlannedTime({ localDate: "2026-03-29", localTime: "01:30", timeZone: "Europe/London" }));
  assert.throws(() => normalizePlannedTime({ localDate: "2026-10-25", localTime: "01:30", timeZone: "Europe/London" }));
  const earlier = normalizePlannedTime({ localDate: "2026-10-25", localTime: "01:30", timeZone: "Europe/London", disambiguation: "earlier" }), later = normalizePlannedTime({ localDate: "2026-10-25", localTime: "01:30", timeZone: "Europe/London", disambiguation: "later" });
  assert.equal(later!.instant.getTime() - earlier!.instant.getTime(), 3_600_000);
});

test("PP051 dated offers use explicit instants and include only the agreed start and end boundaries", () => {
  const start = "2030-12-01T09:00:00Z", end = "2030-12-08T23:59:59Z";
  assert.deepEqual(validateOffer(start, end, new Date(start)), []); assert.deepEqual(validateOffer(start, end, new Date(end)), []);
  assert.ok(validateOffer(start, end, new Date("2030-12-09T00:00:00Z")).some((issue) => issue.field === "planned"));
  assert.ok(validateOffer(start, end, new Date("2030-12-01T08:59:59Z")).some((issue) => issue.field === "planned"));
  assert.ok(validateOffer(null, end, new Date(start)).some((issue) => issue.field === "offer.validFrom"));
  assert.ok(validateOffer(end, start, new Date(start)).some((issue) => issue.field === "offer.validUntil"));
});
