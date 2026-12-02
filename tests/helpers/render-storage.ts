import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ArtworkStorageError, type ArtworkStorage } from "../../lib/artwork/storage";

export function renderFixtureStorage() {
  const objects = new Map<string, Buffer>();
  const uploads = new Map<string, { key: string; contentType: string; byteSize: number }>();
  const calls: { operation: "sign" | "read" | "write" | "remove"; key: string }[] = [];
  const blockedReads = new Map<string, { entered(): void; wait: Promise<void> }>();
  const failReads = new Set<string>();
  const failWrites = new Set<string>();
  let loseWriteResponse = false;
  const storage: ArtworkStorage = {
    async signUpload(input) {
      const url = "https://private-render-fixture.example.test/" + randomUUID() + "?X-Amz-Signature=fixture-private-capability";
      uploads.set(url, input); calls.push({ operation: "sign", key: input.key });
      return { url, headers: { "Content-Type": input.contentType } };
    },
    async read(key) {
      calls.push({ operation: "read", key });
      const blocked = blockedReads.get(key);
      if (blocked) { blockedReads.delete(key); blocked.entered(); await blocked.wait; }
      if (failReads.has(key)) throw new ArtworkStorageError("unavailable");
      const bytes = objects.get(key);
      if (!bytes) throw new ArtworkStorageError("missing");
      return Buffer.from(bytes);
    },
    async writeImmutable({ key, bytes }) {
      calls.push({ operation: "write", key });
      if (failWrites.has(key)) throw new ArtworkStorageError("unavailable");
      if (objects.has(key)) throw new ArtworkStorageError("conflict");
      objects.set(key, Buffer.from(bytes));
      if (loseWriteResponse) { loseWriteResponse = false; throw new ArtworkStorageError("unavailable"); }
    },
    async remove(key) { calls.push({ operation: "remove", key }); objects.delete(key); },
  };
  return {
    storage, objects, uploads, calls, failReads, failWrites,
    upload(url: string, bytes: Buffer) { const target = uploads.get(url); assert.ok(target); objects.set(target.key, Buffer.from(bytes)); return target.key; },
    loseNextWriteResponse() { loseWriteResponse = true; },
    blockRead(key: string) { let entered!: () => void; let release!: () => void; const started = new Promise<void>((resolve) => { entered = resolve; }); const wait = new Promise<void>((resolve) => { release = resolve; }); blockedReads.set(key, { entered, wait }); return { started, release }; },
  };
}
