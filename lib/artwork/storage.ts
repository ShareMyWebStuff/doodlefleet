import "server-only";

import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ARTWORK_CONTENT_TYPES, ARTWORK_MAX_BYTES, ARTWORK_UPLOAD_SECONDS, assertArtworkConfigured, readArtworkConfiguration, type ArtworkConfiguration, type ArtworkContentType } from "@/lib/artwork/config";

export type ArtworkStorage = {
  signUpload(input: { key: string; contentType: ArtworkContentType; byteSize: number; expiresInSeconds: number }): Promise<{ url: string; headers: Record<string, string> }>;
  read(key: string, maximumBytes?: number): Promise<Buffer>;
  writeImmutable(input: { key: string; bytes: Buffer; contentType: ArtworkContentType }): Promise<void>;
  remove(key: string): Promise<void>;
};
export type ArtworkStorageErrorKind = "missing" | "too_large" | "conflict" | "unavailable";
const messages: Record<ArtworkStorageErrorKind, string> = {
  missing: "The private upload has not arrived. Upload the file and retry completion.",
  too_large: "The artwork exceeds the 100 MiB upload limit.",
  conflict: "This private artwork version already exists and cannot be overwritten.",
  unavailable: "Private artwork storage could not complete this request. Retry without replacing the current master.",
};
export class ArtworkStorageError extends Error {
  constructor(readonly kind: ArtworkStorageErrorKind) { super(messages[kind]); this.name = "ArtworkStorageError"; }
}
function failure(error: unknown): ArtworkStorageError {
  if (error instanceof ArtworkStorageError) return error;
  if (error && typeof error === "object") {
    const status = (error as { $metadata?: { httpStatusCode?: unknown } }).$metadata?.httpStatusCode;
    const name = (error as { name?: unknown }).name;
    if (status === 404 || name === "NoSuchKey" || name === "NotFound") return new ArtworkStorageError("missing");
    if (status === 412 || name === "PreconditionFailed" || name === "ConditionalRequestConflict") return new ArtworkStorageError("conflict");
  }
  // Never include provider messages, request headers, object keys or signed URLs.
  return new ArtworkStorageError("unavailable");
}
function key(value: string, prefix?: string) {
  if (typeof value !== "string" || value.length > 1000 || !/^(?:artwork-staging|artwork-versions|artwork-previews|artwork-prints|mockup-sources|mockup-previews|scene-images|listing-media|personalisation-previews|supplier-sample-photos|buyer-proof-files|buyer-proof-previews|case-evidence|portfolio-displays|content-calendar-creatives)\/[A-Za-z0-9_/-]+$/u.test(value) || value.includes("//") || value.endsWith("/") || (prefix && !value.startsWith(prefix + "/"))) throw new ArtworkStorageError("unavailable");
  return value;
}
function byteSize(value: number) {
  if (!Number.isSafeInteger(value) || value < 1 || value > ARTWORK_MAX_BYTES) throw new ArtworkStorageError("too_large");
  return value;
}
function contentType(value: ArtworkContentType) {
  if (!(ARTWORK_CONTENT_TYPES as readonly string[]).includes(value)) throw new ArtworkStorageError("unavailable");
  return value;
}

export function createR2ArtworkStorage(configuration: ArtworkConfiguration = readArtworkConfiguration(), options: { client?: S3Client; presign?: typeof getSignedUrl; timeoutMs?: number } = {}): ArtworkStorage {
  const timeoutMs = options.timeoutMs ?? 60_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw new Error("Use an artwork storage timeout between 1 and 120000 milliseconds.");
  let client = options.client;
  function storageClient() {
    assertArtworkConfigured(configuration);
    client ??= new S3Client({
      region: "auto",
      endpoint: `https://${configuration.accountId}${configuration.jurisdiction ? "." + configuration.jurisdiction : ""}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: configuration.accessKeyId, secretAccessKey: configuration.secretAccessKey },
      requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED", maxAttempts: 2,
    });
    return client;
  }
  async function timed<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new ArtworkStorageError("unavailable")); }, timeoutMs); });
    try { return await Promise.race([operation(controller.signal), expired]); }
    catch (error) { throw failure(error); }
    finally { clearTimeout(timer); controller.abort(); }
  }
  return {
    async signUpload(input) {
      const sdk = storageClient();
      const uploadKey = key(input.key, "artwork-staging");
      const type = contentType(input.contentType); const length = byteSize(input.byteSize);
      if (!Number.isSafeInteger(input.expiresInSeconds) || input.expiresInSeconds < 1 || input.expiresInSeconds > ARTWORK_UPLOAD_SECONDS) throw new ArtworkStorageError("unavailable");
      return timed(async () => {
        const url = await (options.presign ?? getSignedUrl)(sdk, new PutObjectCommand({ Bucket: configuration.bucketName, Key: uploadKey, ContentType: type, ContentLength: length }), { expiresIn: input.expiresInSeconds, signableHeaders: new Set(["content-type", "content-length"]) });
        // Content-Length is signed but set by the browser from the File body;
        // JavaScript must not attempt to set this forbidden request header.
        return { url, headers: { "Content-Type": type } };
      });
    },
    async read(objectKey, maximumBytes = ARTWORK_MAX_BYTES) {
      const sdk = storageClient(); const downloadKey = key(objectKey);
      const maximum = byteSize(maximumBytes);
      return timed(async (signal) => {
        const response = await sdk.send(new GetObjectCommand({ Bucket: configuration.bucketName, Key: downloadKey }), { abortSignal: signal });
        const body = response.Body;
        if (!body || typeof (body as AsyncIterable<unknown>)[Symbol.asyncIterator] !== "function") throw new ArtworkStorageError("unavailable");
        const stop = () => { (body as { destroy?: () => void }).destroy?.(); };
        signal.addEventListener("abort", stop, { once: true });
        try {
          if (response.ContentLength !== undefined && (!Number.isSafeInteger(response.ContentLength) || response.ContentLength < 1 || response.ContentLength > maximum)) throw new ArtworkStorageError("too_large");
          let length = 0; const chunks: Buffer[] = [];
          for await (const value of body as AsyncIterable<Uint8Array | string>) {
            const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
            length += chunk.length;
            if (length > maximum) throw new ArtworkStorageError("too_large");
            chunks.push(chunk);
          }
          if (!length || (response.ContentLength !== undefined && response.ContentLength !== length)) throw new ArtworkStorageError("unavailable");
          return Buffer.concat(chunks, length);
        } finally { signal.removeEventListener("abort", stop); stop(); }
      });
    },
    async writeImmutable(input) {
      const sdk = storageClient(); const finalKey = key(input.key);
      if (!finalKey.startsWith("artwork-versions/") && !finalKey.startsWith("artwork-previews/") && !finalKey.startsWith("artwork-prints/") && !finalKey.startsWith("mockup-sources/") && !finalKey.startsWith("mockup-previews/") && !finalKey.startsWith("scene-images/") && !finalKey.startsWith("listing-media/") && !finalKey.startsWith("personalisation-previews/") && !finalKey.startsWith("supplier-sample-photos/") && !finalKey.startsWith("buyer-proof-files/") && !finalKey.startsWith("buyer-proof-previews/") && !finalKey.startsWith("case-evidence/") && !finalKey.startsWith("portfolio-displays/") && !finalKey.startsWith("content-calendar-creatives/")) throw new ArtworkStorageError("unavailable");
      if (!Buffer.isBuffer(input.bytes)) throw new ArtworkStorageError("unavailable");
      const length = byteSize(input.bytes.length); const type = contentType(input.contentType);
      await timed(async (signal) => {
        await sdk.send(new PutObjectCommand({ Bucket: configuration.bucketName, Key: finalKey, Body: input.bytes, ContentLength: length, ContentType: type, CacheControl: "private, no-store", IfNoneMatch: "*" }), { abortSignal: signal });
      });
    },
    async remove(objectKey) {
      const sdk = storageClient(); const stagingKey = key(objectKey, "artwork-staging");
      await timed(async (signal) => { await sdk.send(new DeleteObjectCommand({ Bucket: configuration.bucketName, Key: stagingKey }), { abortSignal: signal }); });
    },
  };
}
