import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { ARTWORK_MAX_BYTES, ArtworkConfigurationError, readArtworkConfiguration, type ArtworkConfiguration } from "../lib/artwork/config";
import { ArtworkStorageError, createR2ArtworkStorage } from "../lib/artwork/storage";

const configuration = (): ArtworkConfiguration => ({ accountId: "a".repeat(32), bucketName: "private-artwork-fixture", accessKeyId: "fixture-access-key", secretAccessKey: "fixture-private-key-never-log", jurisdiction: "" });
const stagingKey = "artwork-staging/workspace-a/artwork-a/upload-a";
const versionKey = "artwork-versions/workspace-a/artwork-a/version-a";
const kind = (expected: string) => (error: unknown) => error instanceof ArtworkStorageError && error.kind === expected;

test("PP-013 R2 capabilities sign only short-lived PUTs to server staging keys with exact type and size", async () => {
  const config = configuration();
  const client = new S3Client({ region: "auto", endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`, credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }, requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" });
  const storage = createR2ArtworkStorage(config, { client });
  const signed = await storage.signUpload({ key: stagingKey, contentType: "image/png", byteSize: 421, expiresInSeconds: 600 });
  const url = new URL(signed.url);
  assert.equal(url.hostname, `${config.bucketName}.${config.accountId}.r2.cloudflarestorage.com`); assert.equal(url.protocol, "https:");
  assert.match(url.pathname, /artwork-staging\/workspace-a\/artwork-a\/upload-a/u);
  assert.equal(url.searchParams.get("X-Amz-Expires"), "600");
  assert.match(url.searchParams.get("X-Amz-SignedHeaders") ?? "", /content-length/u); assert.match(url.searchParams.get("X-Amz-SignedHeaders") ?? "", /content-type/u);
  assert.ok(url.searchParams.has("X-Amz-Signature")); assert.doesNotMatch(signed.url, new RegExp(config.secretAccessKey)); assert.deepEqual(signed.headers, { "Content-Type": "image/png" });
  await assert.rejects(storage.signUpload({ key: versionKey, contentType: "image/png", byteSize: 421, expiresInSeconds: 600 }), kind("unavailable"));
  await assert.rejects(storage.signUpload({ key: stagingKey, contentType: "image/png", byteSize: 421, expiresInSeconds: 601 }), kind("unavailable"));
  await assert.rejects(storage.signUpload({ key: stagingKey, contentType: "image/png", byteSize: ARTWORK_MAX_BYTES + 1, expiresInSeconds: 600 }), kind("too_large"));
  client.destroy();
});

test("PP-013 private storage preserves exact buffers, uses conditional immutable writes and never deletes completed masters", async () => {
  const config = configuration(); const client = new S3Client({ region: "auto", credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } });
  const bytes = Buffer.from("private original fixture master");
  const commands: (GetObjectCommand | PutObjectCommand | DeleteObjectCommand)[] = [];
  client.send = (async (command: GetObjectCommand | PutObjectCommand | DeleteObjectCommand) => {
    commands.push(command);
    if (command instanceof GetObjectCommand) return { Body: Readable.from([bytes.subarray(0, 8), bytes.subarray(8)]), ContentLength: bytes.length };
    return {};
  }) as typeof client.send;
  const storage = createR2ArtworkStorage(config, { client });
  assert.deepEqual(await storage.read(stagingKey), bytes);
  await storage.writeImmutable({ key: versionKey, bytes, contentType: "image/png" });
  const written = commands.find((command) => command instanceof PutObjectCommand)!;
  assert.equal(written.input.Key, versionKey); assert.equal(written.input.IfNoneMatch, "*"); assert.equal(written.input.CacheControl, "private, no-store"); assert.equal(written.input.ContentLength, bytes.length); assert.deepEqual(written.input.Body, bytes);
  await storage.remove(stagingKey);
  assert.ok(commands.at(-1) instanceof DeleteObjectCommand);
  const count = commands.length;
  await assert.rejects(storage.remove(versionKey), kind("unavailable"));
  await assert.rejects(storage.writeImmutable({ key: stagingKey, bytes, contentType: "image/png" }), kind("unavailable"));
  await assert.rejects(storage.read("artwork-versions/../foreign"), kind("unavailable"));
  assert.equal(commands.length, count, "Invalid keys are refused before any SDK request.");
  client.destroy();
});

test("PP-013 storage bounds full streamed bytes and classifies provider failures without leaking private diagnostics", async () => {
  const config = configuration(); const client = new S3Client({ region: "auto", credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } });
  let mode = "chunked";
  client.send = (async () => {
    if (mode === "chunked") return { Body: Readable.from([Buffer.from("abc"), Buffer.from("def")]) };
    if (mode === "declared") return { Body: Readable.from([Buffer.from("abc")]), ContentLength: 8 };
    if (mode === "truncated") return { Body: Readable.from([Buffer.from("abc")]), ContentLength: 5 };
    const error = new Error("fixture-provider-private-key-and-signed-url-do-not-expose") as Error & { $metadata: { httpStatusCode: number } };
    error.$metadata = { httpStatusCode: mode === "missing" ? 404 : mode === "conflict" ? 412 : 503 }; throw error;
  }) as typeof client.send;
  const storage = createR2ArtworkStorage(config, { client });
  await assert.rejects(storage.read(stagingKey, 5), kind("too_large"));
  mode = "declared"; await assert.rejects(storage.read(stagingKey, 5), kind("too_large"));
  mode = "truncated"; await assert.rejects(storage.read(stagingKey, 5), kind("unavailable"));
  mode = "missing"; await assert.rejects(storage.read(stagingKey), kind("missing"));
  mode = "conflict"; await assert.rejects(storage.writeImmutable({ key: versionKey, bytes: Buffer.from("data"), contentType: "image/png" }), kind("conflict"));
  mode = "failure";
  await assert.rejects(storage.read(stagingKey), (error: unknown) => { assert.ok(kind("unavailable")(error)); assert.doesNotMatch(String(error), /fixture-provider|signed-url|private-key/u); return true; });
  client.destroy();
});

test("PP-013 incomplete R2 configuration fails closed without requesting credentials or exposing them", async () => {
  const config = readArtworkConfiguration({ R2_ACCOUNT_ID: "not-an-account", R2_BUCKET_NAME: "private-fixture", R2_ACCESS_KEY_ID: "fixture-access-key", R2_SECRET_ACCESS_KEY: "fixture-private-key", R2_JURISDICTION: "unknown" });
  const storage = createR2ArtworkStorage(config);
  await assert.rejects(storage.signUpload({ key: stagingKey, contentType: "image/png", byteSize: 10, expiresInSeconds: 60 }), (error: unknown) => { assert.ok(error instanceof ArtworkConfigurationError); assert.doesNotMatch(String(error), /fixture-private-key|not-an-account/u); return true; });
});

test("PP-013 stalled storage operations time out with a safe retryable error", async () => {
  const config = configuration(); const client = new S3Client({ region: "auto", credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } });
  client.send = (() => new Promise(() => {})) as typeof client.send;
  const storage = createR2ArtworkStorage(config, { client, timeoutMs: 20 });
  await assert.rejects(storage.read(stagingKey), kind("unavailable"));
  client.destroy();
});
