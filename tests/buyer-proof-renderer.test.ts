import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import test from "node:test";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { PERSONALISATION_FONTS, type PersonalisationField } from "../lib/personalisation/text";
import type { PersonalisationSnapshot } from "../lib/personalisation/policy";
import { renderPersonalisationProduction, PersonalisationRenderError } from "../lib/personalisation/renderer";
import { renderArtworkPreview } from "../lib/render-jobs/renderer";
import { normalizePreviewSettings } from "../lib/render-jobs/policy";
import { BUYER_PROOF_RENDERER_VERSION, isBuyerProofRender, normalizeBuyerProofRenderSettings } from "../lib/buyer-proofs/render-settings";
import { ArtworkStorageError, createR2ArtworkStorage } from "../lib/artwork/storage";

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const dimensions = { width: 2000, height: 2500 };
async function fixture() {
  const base = await sharp({ create: { ...dimensions, channels: 4, background: "#FFFFFF00" } }).composite([{ input: Buffer.from('<svg width="2000" height="2500"><path d="M0 0h80v80H0z M1920 2420h80v80h-80z" fill="#0055AA"/></svg>') }]).withMetadata({ density: 300 }).png().toBuffer();
  const field: PersonalisationField = { id: "child-name", label: "Child's name", bounds: { x: 200, y: 1700, width: 1600, height: 400 }, fontId: "geist", fontSize: 150, minFontSize: 100, color: "#243A2B", align: "center", maxLength: 24, multiline: true, required: true, overflow: "reject", lineHeight: 1.2, sampleText: "Elodie" };
  const font = PERSONALISATION_FONTS.find((font) => font.id === field.fontId)!;
  const snapshot: PersonalisationSnapshot = { field, policy: { buyerApprovalRequired: true, revisionAllowance: 1, reminderHours: 48, reminderReference: "proof_sent" }, font: { id: font.id, name: font.family, sha256: font.sha256, license: font.license }, print: { approvalId: randomUUID(), preparationId: randomUUID(), revision: 1, artworkId: randomUUID(), versionId: randomUUID(), ...dimensions, checksum: digest(base), title: "Nursery proof fixture" }, preview: { id: randomUUID(), sha256: "a".repeat(64), width: 1280, height: 1600, rendererVersion: "agreed-preview", metrics: [] }, previous: null };
  return { base, snapshot };
}

test("PP033 production draws the exact accented purchase-time text at full print resolution without altering the retained base", async () => {
  const { base, snapshot } = await fixture(), original = digest(base);
  const first = await renderPersonalisationProduction({ base, snapshot, text: "Elodie" }), corrected = await renderPersonalisationProduction({ base, snapshot, text: "\u00c9lodie" });
  assert.equal(first.width, dimensions.width); assert.equal(first.height, dimensions.height); assert.equal(first.byteSize, first.bytes.length); assert.equal(first.sha256, digest(first.bytes)); assert.notEqual(first.sha256, corrected.sha256); assert.equal(digest(base), original);
  assert.equal((await sharp(corrected.bytes).metadata()).density, 300); assert.equal((await sharp(corrected.bytes).metadata()).hasAlpha, true);
  assert.equal((await renderPersonalisationProduction({ base, snapshot, text: "\u00c9lodie" })).sha256, corrected.sha256, "Crash recovery must reproduce the exact immutable output bytes.");
  const source = await sharp(base).ensureAlpha().raw().toBuffer(), output = await sharp(corrected.bytes).ensureAlpha().raw().toBuffer();
  let changed = 0;
  for (let index = 0; index < source.length; index += 4) {
    if (source.subarray(index, index + 4).equals(output.subarray(index, index + 4))) continue;
    const pixel = index / 4, x = pixel % dimensions.width, y = Math.floor(pixel / dimensions.width);
    assert.ok(x >= snapshot.field.bounds.x && x < snapshot.field.bounds.x + snapshot.field.bounds.width && y >= snapshot.field.bounds.y && y < snapshot.field.bounds.y + snapshot.field.bounds.height, "Personalisation must not replace the purchased crop, border or edge markers."); changed++;
  }
  assert.ok(changed > 1000);
});

test("PP033 buyer preview is a downsample of the retained production file, including its accented glyph pixels and transparency", async () => {
  const { base, snapshot } = await fixture(), production = await renderPersonalisationProduction({ base, snapshot, text: "\u00c9lodie\nNursery" });
  const preview = await renderArtworkPreview(production.bytes, normalizePreviewSettings());
  assert.equal(preview.width, 1280); assert.equal(preview.height, 1600); assert.equal(preview.hasAlpha, true);
  const plain = await renderPersonalisationProduction({ base, snapshot, text: "Elodie\nNursery" });
  assert.notEqual((await renderArtworkPreview(plain.bytes, normalizePreviewSettings())).sha256, preview.sha256);
  assert.equal(production.sha256, digest(production.bytes));
});

test("PP033 production refuses changed base bytes, unverified fonts, wrong dimensions and invalid or overflowing buyer input", async () => {
  const { base, snapshot } = await fixture();
  for (const change of [ { ...snapshot, print: { ...snapshot.print, checksum: "0".repeat(64) } }, { ...snapshot, print: { ...snapshot.print, width: 1999 } }, { ...snapshot, font: { ...snapshot.font, sha256: "0".repeat(64) } } ]) await assert.rejects(renderPersonalisationProduction({ base, snapshot: change, text: "Elodie" }), PersonalisationRenderError);
  for (const text of ["", "a".repeat(25), "WWWWWWWWWWWWWWWWWWWWWWWW", "Elodie\u0000"]) await assert.rejects(renderPersonalisationProduction({ base, snapshot, text }), PersonalisationRenderError);
});

test("PP033 render identity contains only exact proof/line dependency IDs and rejects extra private input", () => {
  const proofId = randomUUID(), lineId = randomUUID(), productionRenderId = randomUUID();
  assert.ok(BUYER_PROOF_RENDERER_VERSION.length <= 80);
  assert.deepEqual(normalizeBuyerProofRenderSettings({ kind: "buyer-proof-production", proofId, lineId }), { kind: "buyer-proof-production", proofId, lineId });
  assert.deepEqual(normalizeBuyerProofRenderSettings({ kind: "buyer-proof-preview", proofId, lineId, productionRenderId }), { kind: "buyer-proof-preview", proofId, lineId, productionRenderId });
  assert.equal(isBuyerProofRender({ kind: "buyer-proof-production" }), true); assert.equal(isBuyerProofRender({ kind: "preview" }), false);
  for (const input of [ { kind: "buyer-proof-preview", proofId, lineId }, { kind: "buyer-proof-production", proofId, lineId, text: "private buyer wording" }, { kind: "buyer-proof-production", proofId, lineId: "other-line" } ]) assert.throws(() => normalizeBuyerProofRenderSettings(input));
});

test("PP033 real R2 adapter permits immutable production/preview keys while refusing browser upload capabilities for them", async () => {
  const configuration = { accountId: "a".repeat(32), bucketName: "buyer-proof-fixture", accessKeyId: "fixture-access", secretAccessKey: "fixture-secret", jurisdiction: "" as const };
  const client = new S3Client({ region: "auto", credentials: { accessKeyId: configuration.accessKeyId, secretAccessKey: configuration.secretAccessKey } }), commands: PutObjectCommand[] = [], bytes = Buffer.from("private proof fixture bytes");
  client.send = (async (command: GetObjectCommand | PutObjectCommand) => {
    if (command instanceof GetObjectCommand) return { Body: Readable.from([bytes]), ContentLength: bytes.length };
    commands.push(command); return {};
  }) as typeof client.send;
  const storage = createR2ArtworkStorage(configuration, { client });
  try {
    for (const prefix of ["buyer-proof-files", "buyer-proof-previews"]) {
      const key = `${prefix}/${randomUUID()}/${randomUUID()}/output`;
      await storage.writeImmutable({ key, bytes, contentType: "image/png" });
      const request = commands.at(-1)!;
      assert.equal(request.input.Key, key); assert.equal(request.input.IfNoneMatch, "*"); assert.equal(request.input.CacheControl, "private, no-store"); assert.deepEqual(request.input.Body, bytes); assert.deepEqual(await storage.read(key), bytes);
      await assert.rejects(storage.signUpload({ key, contentType: "image/png", byteSize: bytes.length, expiresInSeconds: 600 }), (error: unknown) => error instanceof ArtworkStorageError && error.kind === "unavailable");
    }
    assert.equal(commands.length, 2, "Only conditional server-side writes can reach the SDK for the two proof outputs.");
  } finally { client.destroy(); }
});
