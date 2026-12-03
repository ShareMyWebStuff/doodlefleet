import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import test from "node:test";
import sharp from "sharp";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createR2ArtworkStorage, ArtworkStorageError } from "../lib/artwork/storage";
import { CASE_EVIDENCE_MAX_BYTES, CUSTOMER_CASE_EVIDENCE_MAX_PIXELS, inspectCustomerCaseEvidence } from "../lib/customer-cases/evidence";
import { WorkspaceAccessError } from "../lib/workspaces/access";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const kind = (expected: string) => (error: unknown) => error instanceof ArtworkStorageError && error.kind === expected;
async function photo() { return sharp({ create: { width: 31, height: 19, channels: 4, background: { r: 42, g: 106, b: 139, alpha: 0.45 } } }).png().toBuffer(); }

test("PP036 case evidence validates the complete original PNG and preserves private checksum/transparency metadata", async () => {
  const bytes = await photo(), original = Buffer.from(bytes), metadata = await inspectCustomerCaseEvidence(bytes);
  assert.equal(CASE_EVIDENCE_MAX_BYTES, 10 * 1024 * 1024); assert.equal(CUSTOMER_CASE_EVIDENCE_MAX_PIXELS, 50_000_000);
  assert.deepEqual(metadata, { contentType: "image/png", byteSize: bytes.length, width: 31, height: 19, sha256: sha(original), hasAlpha: true, orientation: 1 });
  assert.deepEqual(bytes, original, "Evidence verification never rewrites the retained original.");
});

test("PP036 JPEG orientation is recorded with displayed dimensions while the original bytes remain unchanged", async () => {
  const bytes = await sharp({ create: { width: 17, height: 29, channels: 3, background: "#6b814d" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer(), original = Buffer.from(bytes), metadata = await inspectCustomerCaseEvidence(bytes);
  assert.equal(metadata.contentType, "image/jpeg"); assert.equal(metadata.orientation, 6); assert.equal(metadata.width, 29); assert.equal(metadata.height, 17); assert.equal(metadata.hasAlpha, false); assert.equal(metadata.sha256, sha(original)); assert.deepEqual(bytes, original);
});

test("PP036 renamed, truncated or oversized evidence cannot become a completed photo", async () => {
  const valid = await photo();
  for (const bytes of [Buffer.from("<svg><script>private fixture</script></svg>"), Buffer.from("GIF89a"), valid.subarray(0, 40), Buffer.alloc(CASE_EVIDENCE_MAX_BYTES + 1)]) await assert.rejects(inspectCustomerCaseEvidence(bytes), (error) => error instanceof WorkspaceAccessError && error.status === 400 && /PNG or JPEG case photo/u.test(error.message));
});

test("PP036 private R2 evidence uses immutable conditional writes and cannot be signed for browser overwrite or deleted as staging", async () => {
  const config = { accountId: "a".repeat(32), bucketName: "private-case-fixture", accessKeyId: "fixture-case-access", secretAccessKey: "fixture-case-private-secret", jurisdiction: "" as const }, client = new S3Client({ region: "auto", credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } });
  const bytes = await photo(), key = `case-evidence/workspace-a/${randomUUID()}/${randomUUID()}/original`, commands: (PutObjectCommand | GetObjectCommand | DeleteObjectCommand)[] = [];
  client.send = (async (command: PutObjectCommand | GetObjectCommand | DeleteObjectCommand) => { commands.push(command); if (command instanceof GetObjectCommand) return { ContentLength: bytes.length, Body: Readable.from([bytes.subarray(0, 13), bytes.subarray(13)]) }; return {}; }) as typeof client.send;
  const storage = createR2ArtworkStorage(config, { client });
  await storage.writeImmutable({ key, bytes, contentType: "image/png" }); const write = commands[0] as PutObjectCommand;
  assert.equal(write.input.Key, key); assert.equal(write.input.Bucket, config.bucketName); assert.equal(write.input.IfNoneMatch, "*"); assert.equal(write.input.CacheControl, "private, no-store"); assert.equal(write.input.ContentLength, bytes.length); assert.deepEqual(write.input.Body, bytes);
  assert.deepEqual(await storage.read(key, CASE_EVIDENCE_MAX_BYTES), bytes);
  const before = commands.length;
  await assert.rejects(storage.signUpload({ key, contentType: "image/png", byteSize: bytes.length, expiresInSeconds: 60 }), kind("unavailable"));
  await assert.rejects(storage.remove(key), kind("unavailable"));
  await assert.rejects(storage.read("case-evidence/../foreign"), kind("unavailable"));
  assert.equal(commands.length, before, "Unsafe final-key capabilities are denied before an R2 request."); client.destroy();
});
