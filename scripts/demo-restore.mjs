import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

/** Real saved-backup -> isolated PostgreSQL/files restore; no live credentials. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((value) => value !== "--smoke")) { console.error("Usage: npm run demo:restore -- [--smoke]"); process.exitCode = 1; return; }
  let source, target, directory; const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live provider requests are disabled in the restore fixture."); };
    const [{ createTestDatabase }, { restoreFixtures }, { createRestoreService }, { assetPath }] = await Promise.all([import("../tests/helpers/database.ts"), import("../tests/helpers/restore-fixtures.ts"), import("../lib/restore/service.ts"), import("../lib/restore/files.ts")]);
    console.log("Preparing two isolated local PostgreSQL databases and private fixture storage. No business database is read or reset.");
    source = await createTestDatabase(); target = await createTestDatabase(); directory = await mkdtemp(join(tmpdir(), "doodlefleet-restore-demo-"));
    const fixture = await restoreFixtures(source), service = createRestoreService({ database: source.prisma, storage: fixture.store.storage, sourceDatabaseUrl: source.connectionString });
    const backup = join(directory, "saved-private-backup"), files = join(directory, "restored-private-files"), saved = await service.backup(fixture.owner, fixture.workspace.id, { directory: backup });
    assert.equal(saved.manifest.files.length, 2); console.log("1. Saved a private relational backup plus both immutable T-Rex master versions. The manifest is anchored by its SHA-256 in append-only audit history.");
    const input = { directory: backup, targetDatabaseUrl: target.connectionString, targetStorageDirectory: files };
    const result = await service.restore(fixture.owner, fixture.workspace.id, input); assert.equal(result.outcome, "passed", JSON.stringify(result.mismatches)); assert.equal(result.assets.matchedFiles, 2);
    console.log(`2. Restored actual PostgreSQL rows into the empty second database: ${result.counts.checkedTables} table counts/digests and ${result.relationships.checked} relationship definitions match. Both master versions match their original checksums.`);
    const version = fixture.versions[0]; await writeFile(assetPath(files, `artwork-${version.id}`), Buffer.from("CORRUPTED-ISOLATED-RESTORE"));
    const failed = await service.verify(fixture.owner, fixture.workspace.id, input); assert.equal(failed.outcome, "failed"); assert.ok(failed.mismatches.some((item) => item.code === "asset_checksum" && item.versionId === version.id));
    assert.deepEqual(await readFile(assetPath(backup, `artwork-${version.id}`)), fixture.originals[0]);
    assert.deepEqual((await fixture.service.download(fixture.owner, fixture.workspace.id, fixture.artworkId, version.id)).bytes, fixture.originals[0]);
    console.log(`3. Corrupting restored version ${version.id} produces a failed rehearsal naming that exact version. The saved backup and original private bytes remain unchanged.`);
    const history = await service.history(fixture.owner, fixture.workspace.id); assert.equal(history.length, 2); assert.ok(history.some((item) => item.outcome === "passed") && history.some((item) => item.outcome === "failed"));
    console.log("4. The named actor, workspace, run time, manifest checksum, counts and mismatch evidence remain in rehearsal history.");
  } catch { console.error("The isolated restore fixture failed. Run focused restore tests for diagnostics; credentials, database rows and private paths are not printed."); process.exitCode = 1; }
  finally {
    globalThis.fetch = previousFetch; await target?.close(); await source?.close();
    if (directory) { const actual = await realpath(directory); if (dirname(resolve(actual)) !== resolve(tmpdir()) || !basename(actual).startsWith("doodlefleet-restore-demo-")) throw new Error("Refusing unexpected restore demo cleanup."); await rm(actual, { recursive: true, force: true }); }
    console.log("Isolated restore databases and private fixture files removed.");
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Isolated restore cleanup could not complete; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
