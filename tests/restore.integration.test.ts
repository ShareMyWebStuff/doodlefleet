import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { createRestoreService } from "../lib/restore/service";
import { assetPath, newPrivateDirectory } from "../lib/restore/files";
import { restoreHash } from "../lib/restore/database";
import { assertNotRestoreTarget } from "../lib/restore/isolation";
import { createArtworkService } from "../lib/artwork/service";
import { createTestDatabase } from "./helpers/database";
import { restoreFixtures } from "./helpers/restore-fixtures";

test("PP043 restores a saved private backup into an isolated database and identifies exact missing or corrupt master versions", { timeout: 240_000 }, async (t) => {
  const source = await createTestDatabase(), target = await createTestDatabase(), directory = await mkdtemp(join(tmpdir(), "doodlefleet-restore-"));
  t.after(async () => { await target.close(); await source.close(); const actual = await realpath(directory); if (dirname(resolve(actual)) !== resolve(tmpdir()) || !basename(actual).startsWith("doodlefleet-restore-")) throw new Error("Refusing unexpected restore fixture cleanup."); await rm(actual, { recursive: true, force: true }); });
  const fixture = await restoreFixtures(source), { owner, workspace } = fixture;
  const restore = createRestoreService({ database: source.prisma, storage: fixture.store.storage, sourceDatabaseUrl: source.connectionString });
  const backupDirectory = join(directory, "saved-backup"), targetStorageDirectory = join(directory, "isolated-files");
  const saved = await restore.backup(owner, workspace.id, { directory: backupDirectory });
  const input = { directory: backupDirectory, targetDatabaseUrl: target.connectionString, targetStorageDirectory };

  await t.test("the manifest is saved before restore and distinguishes full database counts from selected-workspace masters", async () => {
    assert.equal(saved.manifest.format, "doodlefleet-private-backup-v1");
    assert.equal(saved.manifest.artworkVersionCount, 2); assert.equal(saved.manifest.files.length, 2);
    assert.ok(saved.manifest.files.every((file) => file.objectKey.startsWith(`artwork-versions/${workspace.id}/`)));
    assert.ok(!saved.manifest.files.some((file) => file.versionId === fixture.otherVersion.id));
    assert.equal(saved.manifest.scope.database, "complete-private-database");
    assert.equal(saved.manifest.scope.privateFiles, "selected-workspace-completed-artwork-versions");
    assert.equal(restoreHash(await readFile(join(backupDirectory, "manifest.json"))), saved.manifestSha256);
    assert.ok(await source.prisma.governanceAudit.findFirst({ where: { action: "workspace_backup_saved", subjectId: saved.backupId, version: saved.manifestSha256 } }));
  });
  await t.test("a real isolated PostgreSQL import preserves counts, relationship edges, both versions and their original bytes", async () => {
    const result = await restore.restore(owner, workspace.id, input);
    assert.equal(result.outcome, "passed", JSON.stringify(result.mismatches)); assert.equal(result.mismatches.length, 0);
    assert.equal(result.counts.checkedTables, result.counts.expectedTables); assert.equal(result.counts.actualRecords, result.counts.expectedRecords);
    assert.equal(result.relationships.checked, result.relationships.expected); assert.ok(result.relationships.matchedEdges > 0);
    assert.deepEqual(result.assets, { expectedVersions: 2, actualVersions: 2, expectedFiles: 2, matchedFiles: 2 });
    assert.equal(await target.prisma.artworkVersion.count({ where: { workspaceId: workspace.id } }), 2);
    await assert.rejects(assertNotRestoreTarget(target.prisma), /isolated restore rehearsal/u);
    await assertNotRestoreTarget(source.prisma);
    const sourceReadCount = fixture.store.calls.filter((call) => call.operation === "read").length;
    const restoredArtwork = createArtworkService({ database: target.prisma, storage: fixture.store.storage });
    await assert.rejects(restoredArtwork.download(owner, workspace.id, fixture.artworkId, fixture.versions[0].id), /isolated restore rehearsal/u);
    assert.equal(fixture.store.calls.filter((call) => call.operation === "read").length, sourceReadCount, "A restored private download must stop before it reads an original R2 key.");
    for (const [index, version] of fixture.versions.entries()) assert.deepEqual(await readFile(assetPath(targetStorageDirectory, `artwork-${version.id}`)), fixture.originals[index]);
    const retained = await restore.history(owner, workspace.id); assert.equal(retained[0].id, result.id); assert.equal(retained[0].actorId, owner.id);
    assert.ok(!JSON.stringify(retained).includes("actualRecords")); assert.ok(!JSON.stringify(retained).includes("matchedEdges"));
  });
  await t.test("a corrupted restored file records its exact immutable version while the source and saved backup remain intact", async () => {
    const first = fixture.versions[0]; await writeFile(assetPath(targetStorageDirectory, `artwork-${first.id}`), Buffer.from("CORRUPTED-RESTORED-FIXTURE"));
    const result = await restore.verify(owner, workspace.id, input); assert.equal(result.outcome, "failed");
    assert.ok(result.mismatches.some((item) => item.code === "asset_checksum" && item.versionId === first.id && item.expected === first.sha256));
    assert.equal(result.assets.matchedFiles, 1);
    assert.deepEqual(await readFile(assetPath(backupDirectory, `artwork-${first.id}`)), fixture.originals[0]);
    assert.deepEqual((await fixture.service.download(owner, workspace.id, fixture.artworkId, first.id)).bytes, fixture.originals[0]);
  });
  await t.test("a target assets junction cannot follow files back into the saved backup and falsely pass", async () => {
    const assets = join(targetStorageDirectory, "assets"), retained = join(targetStorageDirectory, "ordinary-assets");
    await rename(assets, retained); let linked = false;
    try {
      await symlink(join(backupDirectory, "assets"), assets, process.platform === "win32" ? "junction" : "dir"); linked = true;
      const result = await restore.verify(owner, workspace.id, input); assert.equal(result.outcome, "failed");
      assert.equal(result.mismatches.filter((item) => item.code === "asset_symlink").length, 2);
      assert.ok(result.mismatches.every((item) => item.code !== "asset_symlink" || fixture.versions.some((version) => version.id === item.versionId)));
      for (const [index, version] of fixture.versions.entries()) assert.deepEqual(await readFile(assetPath(backupDirectory, `artwork-${version.id}`)), fixture.originals[index]);
    } finally { if (linked) await unlink(assets); await rename(retained, assets); }
  });
  await t.test("a missing restored file has its own exact version failure and never removes the source original", async () => {
    const second = fixture.versions[1]; await unlink(assetPath(targetStorageDirectory, `artwork-${second.id}`));
    const result = await restore.verify(owner, workspace.id, input); assert.equal(result.outcome, "failed");
    assert.ok(result.mismatches.some((item) => item.code === "asset_missing" && item.versionId === second.id));
    assert.deepEqual((await fixture.service.download(owner, workspace.id, fixture.artworkId, second.id)).bytes, fixture.originals[1]);
  });
  await t.test("source/nonempty/remote targets, foreign workspaces and altered manifests are rejected before replacement", async () => {
    await assert.rejects(newPrivateDirectory(resolve("public", "forbidden-restore-rehearsal")), /publicly served/u);
    await assert.rejects(restore.restore(owner, workspace.id, { ...input, targetDatabaseUrl: source.connectionString, targetStorageDirectory: join(directory, "forbidden-source") }), /source database/u);
    await assert.rejects(restore.restore(owner, workspace.id, { ...input, targetStorageDirectory: join(directory, "forbidden-nonempty") }), /contains records/u);
    await assert.rejects(restore.restore(owner, workspace.id, { ...input, targetDatabaseUrl: "postgresql://not-a-secret@database.example.test/source" }), /dedicated local/u);
    await assert.rejects(restore.history(owner, fixture.otherWorkspace.id), /unavailable|authorise|grant/u);
    const manifestPath = join(backupDirectory, "manifest.json"), original = await readFile(manifestPath), changed = JSON.parse(original.toString("utf8")); changed.artworkVersionCount = 900;
    await writeFile(manifestPath, JSON.stringify(changed));
    await assert.rejects(restore.verify(owner, workspace.id, input), /immutable source audit checksum/u);
    await writeFile(manifestPath, original);
    assert.equal(await source.prisma.artworkVersion.count({ where: { workspaceId: workspace.id } }), 2);
  });
  await t.test("relationship corruption is detected from restored PostgreSQL rows instead of trusting manifest counters", async () => {
    const client = await target.pool.connect();
    try { await client.query("BEGIN"); await client.query("SET LOCAL session_replication_role='replica'"); await client.query("UPDATE artwork_versions SET artwork_id='missing-restored-artwork' WHERE id=$1", [fixture.versions[0].id]); await client.query("COMMIT"); } finally { client.release(); }
    const result = await restore.verify(owner, workspace.id, input); assert.equal(result.outcome, "failed");
    assert.ok(result.mismatches.some((item) => item.code === "relationship_orphan")); assert.ok(result.mismatches.some((item) => item.code === "record_digest" && item.table === "artwork_versions"));
    assert.equal((await source.prisma.artworkVersion.findUniqueOrThrow({ where: { id: fixture.versions[0].id } })).artworkId, fixture.artworkId);
  });
});
