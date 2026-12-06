import "server-only";
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { restoreHash } from "./database";
import type { RestoreManifest } from "./policy";

export function within(parent: string, target: string) { const path = relative(resolve(parent), resolve(target)); return path === "" || !path.startsWith("..") && !isAbsolute(path); }
function privateLocation(path: string) {
  if ([resolve("public"), resolve(".next", "static")].some((exposed) => within(exposed, path))) throw new WorkspaceAccessError(400, "Private backups and restored files cannot be placed in a publicly served directory.");
}
export async function newPrivateDirectory(path: string) {
  if (!isAbsolute(path)) throw new WorkspaceAccessError(400, "Use an absolute private rehearsal directory.");
  privateLocation(path);
  try { await mkdir(path, { mode: 0o700 }); } catch (error) { if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) throw error; }
  const stat = await lstat(path); if (!stat.isDirectory() || stat.isSymbolicLink() || (await readdir(path)).length) throw new WorkspaceAccessError(409, "Use a new empty private rehearsal directory; existing data is never replaced.");
  const actual = await realpath(path); privateLocation(actual); return actual;
}
export async function existingPrivateDirectory(path: string) {
  if (!isAbsolute(path)) throw new WorkspaceAccessError(400, "Use an absolute private rehearsal directory.");
  privateLocation(path);
  const stat = await lstat(path); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new WorkspaceAccessError(400, "Use an ordinary private directory rather than a symbolic link.");
  const actual = await realpath(path); privateLocation(actual); return actual;
}
export function assetPath(root: string, id: string) {
  if (!/^artwork-[0-9a-f-]{36}$/u.test(id)) throw new WorkspaceAccessError(400, "The backup contains an invalid asset identifier.");
  const path = join(root, "assets", `${id}.bin`); if (!within(root, path)) throw new WorkspaceAccessError(400, "The backup contains an unsafe asset path."); return path;
}
export class RestoreAssetPathError extends Error {
  constructor(readonly code: "asset_missing" | "asset_symlink" | "asset_too_large") { super("The isolated private file is missing, oversized or outside its ordinary storage directory."); this.name = "RestoreAssetPathError"; }
}
export async function privateRead(root: string, name: string, maximumBytes: number) {
  const path = resolve(root, name);
  if (!within(root, path)) throw new RestoreAssetPathError("asset_symlink");
  try {
    const segments = relative(root, path).split(/[\\/]/u); let current = root;
    for (const segment of segments) {
      current = join(current, segment); const metadata = await lstat(current);
      if (metadata.isSymbolicLink() || !within(root, await realpath(current))) throw new RestoreAssetPathError("asset_symlink");
    }
    const metadata = await lstat(path);
    if (!metadata.isFile() || metadata.nlink > 1) throw new RestoreAssetPathError("asset_symlink");
    if (metadata.size > maximumBytes) throw new RestoreAssetPathError("asset_too_large");
    const bytes = await readFile(path);
    if (!within(root, await realpath(path)) || (await lstat(path)).isSymbolicLink()) throw new RestoreAssetPathError("asset_symlink");
    return bytes;
  } catch (error) { if (error instanceof RestoreAssetPathError) throw error; throw new RestoreAssetPathError("asset_missing"); }
}
export async function readRestoreAsset(root: string, id: string, maximumBytes: number) { return privateRead(root, relative(root, assetPath(root, id)), maximumBytes); }
export async function privateWrite(path: string, value: string | Buffer) { await writeFile(path, value, { mode: 0o600, flag: "wx" }); }
export async function loadBackup(directory: string) {
  const root = await existingPrivateDirectory(directory), bytes = await privateRead(root, "manifest.json", 8 * 1024 * 1024);
  let manifest: RestoreManifest;
  try { manifest = JSON.parse(bytes.toString("utf8")) as RestoreManifest; } catch { throw new WorkspaceAccessError(400, "The private backup manifest is invalid."); }
  if (!["doodlefleet-private-backup-v1", "peppypress-private-backup-v1"].includes(manifest.format) || !/^[0-9a-f-]{36}$/u.test(manifest.backupId) || !/^[0-9a-f]{64}$/u.test(manifest.dataSha256) || !/^[0-9a-f]{64}$/u.test(manifest.schemaSha256) || !Array.isArray(manifest.files) || !Array.isArray(manifest.tables) || !Array.isArray(manifest.relationships)) throw new WorkspaceAccessError(400, "The private backup manifest has an unsupported format.");
  const snapshot = await privateRead(root, "database.json", 512 * 1024 * 1024);
  if (restoreHash(snapshot) !== manifest.dataSha256) throw new WorkspaceAccessError(409, "The saved database snapshot does not match its manifest checksum.");
  let data: { schema: unknown; tables: { name: string; rows: string[] }[] };
  try { data = JSON.parse(snapshot.toString("utf8")) as typeof data; } catch { throw new WorkspaceAccessError(400, "The saved database snapshot is invalid."); }
  return { root, manifest, manifestSha256: restoreHash(bytes), data };
}
