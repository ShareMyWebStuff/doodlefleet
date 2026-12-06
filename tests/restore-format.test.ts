import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { restoreHash } from "../lib/restore/database";
import { loadBackup } from "../lib/restore/files";

async function savedBackup(t: TestContext, format: string) {
  const directory = await mkdtemp(join(tmpdir(), "doodlefleet-backup-format-"));
  t.after(async () => {
    const actual = await realpath(directory);
    if (dirname(actual) !== await realpath(tmpdir()) || !basename(actual).startsWith("doodlefleet-backup-format-")) throw new Error("Refusing unexpected backup-format fixture cleanup.");
    await rm(resolve(actual), { recursive: true, force: true });
  });
  const snapshot = JSON.stringify({ schema: { tables: [] }, tables: [] });
  const manifest = JSON.stringify({
    format, backupId: randomUUID(), workspaceId: "fixture-workspace", createdAt: "2026-12-05T12:00:00.000Z",
    scope: { database: "complete-private-database", privateFiles: "selected-workspace-completed-artwork-versions", servesBusinessTraffic: false },
    schemaSha256: restoreHash("fixture-schema"), dataSha256: restoreHash(snapshot), sourceDatabaseFingerprint: "fixture-source",
    tables: [], relationships: [], artworkVersionCount: 0, files: [],
  });
  await writeFile(join(directory, "database.json"), snapshot);
  await writeFile(join(directory, "manifest.json"), manifest);
  return { directory, manifest, snapshot };
}

for (const format of ["doodlefleet-private-backup-v1", "peppypress-private-backup-v1"]) {
  test(`private backup loading preserves ${format} and its original integrity checksum`, async (t) => {
    const saved = await savedBackup(t, format);
    const backup = await loadBackup(saved.directory);
    assert.equal(backup.manifest.format, format);
    assert.equal(backup.manifestSha256, restoreHash(saved.manifest));
    assert.deepEqual(backup.data, JSON.parse(saved.snapshot));
  });
}

test("private backup loading rejects an unknown format", async (t) => {
  const saved = await savedBackup(t, "unrecognised-private-backup-v1");
  await assert.rejects(loadBackup(saved.directory), /unsupported format/u);
});

test("legacy backup support still rejects a modified database snapshot", async (t) => {
  const saved = await savedBackup(t, "peppypress-private-backup-v1");
  await writeFile(join(saved.directory, "database.json"), JSON.stringify({ schema: { tables: [] }, tables: [{ name: "modified", rows: [] }] }));
  await assert.rejects(loadBackup(saved.directory), /snapshot does not match its manifest checksum/u);
});
