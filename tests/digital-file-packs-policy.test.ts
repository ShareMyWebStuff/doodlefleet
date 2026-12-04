import assert from "node:assert/strict";
import test from "node:test";
import { DIGITAL_CHANNEL_RULES, validateDigitalManifest } from "../lib/digital-file-packs/policy";

const file = (id = "file-1", values: Record<string, unknown> = {}) => ({ id, filename: `Kingfisher-${id}.png`, format: "png", contentType: "image/png", byteSize: 1024, ...values });

test("PP049 uses a sourced, versioned Etsy rule set and keeps the conservative byte interpretation explicit", () => {
  assert.equal(DIGITAL_CHANNEL_RULES.maximumFiles, 5);
  assert.equal(DIGITAL_CHANNEL_RULES.maximumFileBytes, 20_000_000);
  assert.equal(DIGITAL_CHANNEL_RULES.source.url, "https://help.etsy.com/hc/en-us/articles/115015628347-How-to-Manage-Your-Digital-Listings");
  assert.match(DIGITAL_CHANNEL_RULES.byteInterpretation, /conservative|does not define/iu);
  assert.equal(validateDigitalManifest({ channel: "etsy", files: [] }).issues[0].code, "files_required");
});

test("PP049 accepts exactly five files and identifies the count limit when a sixth is selected", () => {
  const files = Array.from({ length: 5 }, (_, index) => file(String(index + 1)));
  assert.equal(validateDigitalManifest({ channel: "etsy", files }).valid, true);
  const result = validateDigitalManifest({ channel: "etsy", files: [...files, file("6")] });
  assert.equal(result.valid, false); assert.ok(result.issues.some((issue) => issue.code === "file_count" && /6.*5/u.test(issue.message)));
});

test("PP049 permits the byte boundary and names the exact file one byte over it", () => {
  assert.equal(validateDigitalManifest({ channel: "etsy", files: [file("edge", { byteSize: 20_000_000 })] }).valid, true);
  const result = validateDigitalManifest({ channel: "etsy", files: [file("too-large", { byteSize: 20_000_001 })] });
  assert.equal(result.valid, false); const issue = result.issues.find((entry) => entry.code === "file_size")!;
  assert.equal(issue.fileId, "too-large"); assert.match(issue.message, /Kingfisher-too-large\.png/u); assert.match(issue.message, /20,000,001/u);
});

test("PP049 rejects unsupported files and prevents a misleading extension from changing the verified format", () => {
  const unsupported = validateDigitalManifest({ channel: "etsy", files: [file("unsupported", { filename: "Kingfisher.tiff", format: "tiff", contentType: "image/tiff" })] });
  assert.equal(unsupported.valid, false); assert.ok(unsupported.issues.some((entry) => entry.code === "format" && entry.fileId === "unsupported"));
  const renamed = validateDigitalManifest({ channel: "etsy", files: [file("renamed", { filename: "Kingfisher.pdf" })] });
  assert.equal(renamed.valid, false); assert.ok(renamed.issues.some((entry) => entry.code === "format_mismatch"));
  assert.equal(validateDigitalManifest({ channel: "etsy", files: [file("jpeg", { filename: "Kingfisher.jpg", format: "jpeg", contentType: "image/jpeg" })] }).valid, true);
});

test("PP049 catches invalid or duplicate buyer filenames and unknown destination rules without affecting saved files", () => {
  const files = [file("a", { filename: "Kingfisher.png" }), file("b", { filename: "KINGFISHER.png" }), file("c", { filename: "../Kingfisher.png" })], original = JSON.stringify(files);
  const result = validateDigitalManifest({ channel: "unknown", files });
  assert.equal(result.valid, false); assert.ok(result.issues.some((entry) => entry.code === "channel")); assert.ok(result.issues.some((entry) => entry.code === "filename_duplicate")); assert.ok(result.issues.some((entry) => entry.code === "filename")); assert.equal(JSON.stringify(files), original);
});
