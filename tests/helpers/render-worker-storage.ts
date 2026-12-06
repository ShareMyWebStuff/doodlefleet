import { createHash } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { ArtworkStorageError, type ArtworkStorage } from "../../lib/artwork/storage";
export { ArtworkStorageError } from "../../lib/artwork/storage";

// Loaded only by the separate-process test loader, never by production code.
export function createR2ArtworkStorage(): ArtworkStorage {
  const directory = resolve(process.env.DOODLEFLEET_RENDER_FIXTURE_DIRECTORY ?? "");
  if (dirname(directory) !== resolve(tmpdir()) || !basename(directory).startsWith("doodlefleet-render-worker-fixture-")) throw new Error("Use an isolated render worker fixture directory.");
  const file = (key: string) => join(directory, createHash("sha256").update(key).digest("hex"));
  return {
    async signUpload() { throw new Error("The separate worker fixture cannot issue browser capabilities."); },
    async read(key, maximumBytes) {
      let bytes: Buffer;
      try { bytes = await readFile(file(key)); } catch { throw new ArtworkStorageError("missing"); }
      if (maximumBytes !== undefined && bytes.length > maximumBytes) throw new ArtworkStorageError("too_large");
      return bytes;
    },
    async writeImmutable({ key, bytes }) {
      try { await writeFile(file(key), bytes, { flag: "wx" }); }
      catch (error) { if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") throw new ArtworkStorageError("conflict"); throw new ArtworkStorageError("unavailable"); }
    },
    async remove(key) { await unlink(file(key)); },
  };
}
