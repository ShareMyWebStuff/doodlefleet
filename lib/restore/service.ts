import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Pool, type PoolClient } from "pg";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { getHandoverAccess } from "@/lib/handover/access";
import { databaseFingerprint, databaseRows, databaseSchema, identifier, isolatedTargetPool, relationshipFacts, resetSequences, restoreHash, rowsHash, schemaHash, type RestoreSchema } from "./database";
import { assetPath, existingPrivateDirectory, loadBackup, newPrivateDirectory, privateRead, privateWrite, readRestoreAsset, RestoreAssetPathError, within } from "./files";
import type { RestoreFile, RestoreHistoryEntry, RestoreManifest, RestoreMismatch, RestoreRehearsal } from "./policy";

type Snapshot = { schema: RestoreSchema; tables: { name: string; rows: string[] }[] };
function fail(message: string, status = 400): never { throw new WorkspaceAccessError(status, message); }
function json(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }
function resultDTO(row: { id: string; workspaceId: string; actorId: string; actorName: string; backupId: string; manifestSha256: string; outcome: string; ranAt: Date; completedAt: Date; counts: Prisma.JsonValue; relationships: Prisma.JsonValue; assets: Prisma.JsonValue; mismatches: Prisma.JsonValue }): RestoreRehearsal {
  return { id: row.id, workspaceId: row.workspaceId, actorId: row.actorId, actorName: row.actorName, backupId: row.backupId, manifestSha256: row.manifestSha256, outcome: row.outcome as RestoreRehearsal["outcome"], ranAt: row.ranAt, completedAt: row.completedAt, counts: row.counts as unknown as RestoreRehearsal["counts"], relationships: row.relationships as unknown as RestoreRehearsal["relationships"], assets: row.assets as unknown as RestoreRehearsal["assets"], mismatches: row.mismatches as unknown as RestoreMismatch[] };
}

/** Trusted operator composition root. Only history is suitable for a browser
 * request; backup paths and target database URLs must never be public input. */
export function createRestoreService(configuration: { database: PrismaClient; storage: ArtworkStorage; sourceDatabaseUrl?: string; now?: () => Date }) {
  const { database, storage } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) fail("Use a valid restore rehearsal clock."); return at; }
  async function owner(actor: WorkspaceActor, wid: string) {
    const person = await getVerifiedWorkspaceActor(database, actor), access = await getWorkspaceAccess(database, person, wid);
    if (access.role !== "owner") fail("A full private database backup and restore rehearsal requires the workspace owner and a trusted database operator.", 403);
    return { actor: person, access };
  }
  async function sourcePool(actor: WorkspaceActor, wid: string) {
    const scope = await owner(actor, wid), url = configuration.sourceDatabaseUrl ?? process.env.DATABASE_URL;
    if (!url) fail("Configure the private source database in the trusted operator environment.");
    const pool = new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 10_000 });
    let client: PoolClient | undefined;
    try {
      client = await pool.connect();
      const actual = await databaseFingerprint(client), rows = await database.$queryRaw<{ database: string; address: string; port: number }[]>`SELECT current_database() database,COALESCE(inet_server_addr()::text,'local') address,inet_server_port() port`;
      if (restoreHash(JSON.stringify(rows[0])) !== actual) { fail("The backup connection does not match the authorised source database.", 409); }
      return { pool, client, scope, fingerprint: actual };
    } catch (error) { client?.release(); await pool.end(); throw error; }
  }
  async function record(actor: WorkspaceActor, wid: string, backup: Awaited<ReturnType<typeof loadBackup>>, result: Omit<RestoreRehearsal, "id" | "workspaceId" | "actorId" | "actorName" | "backupId" | "manifestSha256">) {
    return database.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true)`;
      await lockWorkspace(tx, wid); const scope = await owner(actor, wid);
      await tx.$executeRaw`SELECT set_config('peppypress.restore_actor',${scope.actor.id},true),set_config('peppypress.restore_workspace',${wid},true)`;
      const row = await tx.workspaceRestoreRehearsal.create({ data: { workspaceId: wid, actorId: scope.actor.id, actorName: scope.actor.name, backupId: backup.manifest.backupId, manifestSha256: backup.manifestSha256, outcome: result.outcome, ranAt: result.ranAt, completedAt: result.completedAt, counts: json(result.counts), relationships: json(result.relationships), assets: json(result.assets), mismatches: json(result.mismatches) } });
      await appendGovernanceAudit(tx, { workspaceId: wid, actor: scope.actor, action: "restore_rehearsal_recorded", subjectType: "restore_rehearsal", subjectId: row.id, version: backup.manifestSha256, outcome: result.outcome === "passed" ? "confirmed" : "failed", at: now() });
      return resultDTO(row);
    });
  }
  async function savedBackup(actor: WorkspaceActor, wid: string, directory: string) {
    await owner(actor, wid); const backup = await loadBackup(directory);
    if (backup.manifest.workspaceId !== wid) fail("This backup belongs to another workspace.", 403);
    const anchor = await database.governanceAudit.findFirst({ where: { workspaceId: wid, action: "workspace_backup_saved", subjectId: backup.manifest.backupId, version: backup.manifestSha256, outcome: "confirmed" }, select: { id: true } });
    if (!anchor) fail("The saved manifest does not match its immutable source audit checksum.", 409);
    return backup;
  }
  async function checkedTarget(actor: WorkspaceActor, wid: string, backup: Awaited<ReturnType<typeof loadBackup>>, url: string) {
    const scope = await owner(actor, wid), pool = isolatedTargetPool(url);
    let client: PoolClient | undefined;
    try {
      client = await pool.connect(); await client.query("SET TIME ZONE 'UTC'"); await client.query("SET search_path TO public");
      const source = await database.$queryRaw<{ database: string; address: string; port: number }[]>`SELECT current_database() database,COALESCE(inet_server_addr()::text,'local') address,inet_server_port() port`;
      if (await databaseFingerprint(client) === restoreHash(JSON.stringify(source[0]))) { fail("The restore target is the source database. No records were changed.", 409); }
      const schema = await databaseSchema(client);
      if (schemaHash(schema) !== backup.manifest.schemaSha256 || schemaHash(backup.data.schema as RestoreSchema) !== backup.manifest.schemaSha256) { fail("The isolated target schema differs from the saved backup. Apply the matching migrations before restoring.", 409); }
      return { scope, pool, client, schema };
    } catch (error) { client?.release(); await pool.end(); throw error; }
  }
  async function compare(client: PoolClient, backup: Awaited<ReturnType<typeof loadBackup>>, targetRoot: string, started: Date): Promise<Omit<RestoreRehearsal, "id" | "workspaceId" | "actorId" | "actorName" | "backupId" | "manifestSha256">> {
    const mismatches: RestoreMismatch[] = [], counts = { expectedTables: backup.manifest.tables.length, checkedTables: 0, expectedRecords: 0, actualRecords: 0 };
    for (const table of backup.manifest.tables) {
      const rows = await databaseRows(client, table.name); counts.expectedRecords += table.count; counts.actualRecords += rows.length; counts.checkedTables++;
      if (rows.length !== table.count) mismatches.push({ code: "record_count", table: table.name, expected: table.count, actual: rows.length });
      if (rowsHash(rows) !== table.sha256) mismatches.push({ code: "record_digest", table: table.name, expected: table.sha256, actual: rowsHash(rows) });
    }
    const relationships = { expected: backup.manifest.relationships.length, checked: 0, matchedEdges: 0 };
    for (const relation of backup.manifest.relationships) {
      const facts = await relationshipFacts(client, relation); relationships.checked++; relationships.matchedEdges += facts.count;
      if (facts.orphaned) mismatches.push({ code: "relationship_orphan", relationship: `${relation.table}.${relation.name}`, actual: facts.orphaned });
      if (facts.count !== relation.count) mismatches.push({ code: "relationship_count", relationship: `${relation.table}.${relation.name}`, expected: relation.count, actual: facts.count });
    }
    const versions = await client.query<{ count: string }>("SELECT count(*)::text count FROM artwork_versions WHERE workspace_id=$1", [backup.manifest.workspaceId]);
    const assets = { expectedVersions: backup.manifest.artworkVersionCount, actualVersions: Number(versions.rows[0].count), expectedFiles: backup.manifest.files.length, matchedFiles: 0 };
    if (assets.actualVersions !== assets.expectedVersions) mismatches.push({ code: "artwork_version_count", expected: assets.expectedVersions, actual: assets.actualVersions });
    for (const file of backup.manifest.files) {
      try {
        const bytes = await readRestoreAsset(targetRoot, file.id, ARTWORK_MAX_BYTES), checksum = restoreHash(bytes);
        if (bytes.length !== file.byteSize || checksum !== file.sha256) mismatches.push({ code: "asset_checksum", versionId: file.versionId ?? undefined, fileId: file.id, expected: file.sha256, actual: checksum });
        else assets.matchedFiles++;
      } catch (error) { mismatches.push({ code: error instanceof RestoreAssetPathError ? error.code : "asset_missing", versionId: file.versionId ?? undefined, fileId: file.id, expected: file.sha256 }); }
    }
    return { outcome: mismatches.length ? "failed" : "passed", ranAt: started, completedAt: now(), counts, relationships, assets, mismatches };
  }
  return {
    async history(actor: WorkspaceActor, wid: string) {
      return database.$transaction(async (tx) => { await lockWorkspace(tx, wid); await getHandoverAccess(tx, actor, wid, now()); return (await tx.workspaceRestoreRehearsal.findMany({ where: { workspaceId: wid }, orderBy: [{ ranAt: "desc" }, { id: "desc" }], take: 20 })).map((row): RestoreHistoryEntry => {
        const result = resultDTO(row);
        return { id: result.id, workspaceId: result.workspaceId, actorId: result.actorId, actorName: result.actorName, backupId: result.backupId, manifestSha256: result.manifestSha256, outcome: result.outcome, ranAt: result.ranAt, completedAt: result.completedAt,
          counts: { expectedTables: result.counts.expectedTables, checkedTables: result.counts.checkedTables }, relationships: { expected: result.relationships.expected, checked: result.relationships.checked }, assets: result.assets,
          mismatches: result.mismatches.map(({ code, table, relationship, versionId, fileId }) => ({ code, table, relationship, versionId, fileId })) };
      }); });
    },
    async operatorHistory(actor: WorkspaceActor, wid: string) {
      await owner(actor, wid);
      return (await database.workspaceRestoreRehearsal.findMany({ where: { workspaceId: wid }, orderBy: [{ ranAt: "desc" }, { id: "desc" }], take: 20 })).map(resultDTO);
    },
    async backup(actor: WorkspaceActor, wid: string, input: { directory: string }) {
      const source = await sourcePool(actor, wid); let snapshot: Snapshot, manifest: RestoreManifest;
      try {
        await source.client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"); await source.client.query("SET LOCAL TIME ZONE 'UTC'"); await source.client.query("SET LOCAL search_path TO public");
        const schema = await databaseSchema(source.client), tables: Snapshot["tables"] = [], summary: RestoreManifest["tables"] = [];
        for (const table of schema.tables) { const rows = await databaseRows(source.client, table.name); tables.push({ name: table.name, rows }); summary.push({ name: table.name, count: rows.length, sha256: rowsHash(rows) }); }
        const relationships: RestoreManifest["relationships"] = [];
        for (const relation of schema.relationships) { const facts = await relationshipFacts(source.client, relation); if (facts.orphaned) fail("The source contains a broken relationship; resolve it before saving a restore baseline.", 409); relationships.push({ ...relation, count: facts.count }); }
        const versions = await source.client.query<{ id: string; object_key: string; filename: string; sha256: string; byte_size: number }>("SELECT id::text,object_key,filename,sha256,byte_size FROM artwork_versions WHERE workspace_id=$1 ORDER BY id", [wid]);
        const files: RestoreFile[] = versions.rows.map((version) => ({ id: `artwork-${version.id}`, versionId: version.id, objectKey: version.object_key, filename: version.filename, sha256: version.sha256, byteSize: version.byte_size }));
        snapshot = { schema, tables };
        manifest = { format: "doodlefleet-private-backup-v1", backupId: randomUUID(), workspaceId: wid, createdAt: now().toISOString(), scope: { database: "complete-private-database", privateFiles: "selected-workspace-completed-artwork-versions", servesBusinessTraffic: false }, schemaSha256: schemaHash(schema), dataSha256: restoreHash(JSON.stringify(snapshot)), sourceDatabaseFingerprint: source.fingerprint, tables: summary, relationships, artworkVersionCount: versions.rows.length, files };
        await source.client.query("COMMIT");
      } catch (error) { await source.client.query("ROLLBACK").catch(() => {}); throw error; }
      finally { source.client.release(); await source.pool.end(); }
      const directory = await newPrivateDirectory(input.directory); await mkdir(join(directory, "assets"), { mode: 0o700 });
      for (const file of manifest.files) {
        if (!file.objectKey.startsWith(`artwork-versions/${wid}/`) || file.byteSize > ARTWORK_MAX_BYTES) fail("The private master reference does not belong to the selected workspace.", 409);
        const bytes = await storage.read(file.objectKey, ARTWORK_MAX_BYTES);
        if (bytes.length !== file.byteSize || restoreHash(bytes) !== file.sha256) fail("A source master does not match its retained checksum. No restore baseline was accepted.", 409);
        await privateWrite(assetPath(directory, file.id), bytes);
      }
      const serialized = JSON.stringify(manifest), manifestSha256 = restoreHash(serialized);
      if (Buffer.byteLength(JSON.stringify(snapshot), "utf8") > 512 * 1024 * 1024) fail("This portable rehearsal supports up to 512 MiB of private database metadata; use native deployment backup tooling for larger databases.");
      await privateWrite(join(directory, "database.json"), JSON.stringify(snapshot)); await privateWrite(join(directory, "manifest.json"), serialized);
      await database.$transaction(async (tx) => { await lockWorkspace(tx, wid); const scope = await owner(actor, wid); await appendGovernanceAudit(tx, { workspaceId: wid, actor: scope.actor, action: "workspace_backup_saved", subjectType: "workspace_backup", subjectId: manifest.backupId, version: manifestSha256, outcome: "confirmed", at: now() }); });
      return { backupId: manifest.backupId, manifestSha256, manifest };
    },
    async restore(actor: WorkspaceActor, wid: string, input: { directory: string; targetDatabaseUrl: string; targetStorageDirectory: string }) {
      const started = now(), backup = await savedBackup(actor, wid, input.directory), target = await checkedTarget(actor, wid, backup, input.targetDatabaseUrl);
      try {
        for (const table of target.schema.tables) { if ((await target.client.query<{ count: string }>(`SELECT count(*)::text count FROM ${identifier(table.name)}`)).rows[0].count !== "0") fail("The isolated target contains records. Restore refuses to delete or replace any existing database data.", 409); }
        const root = await newPrivateDirectory(input.targetStorageDirectory);
        if (within(backup.root, root) || within(root, backup.root)) fail("Use a separate private storage directory outside the saved backup.", 409);
        const snapshot = backup.data as Snapshot, names = new Set(target.schema.tables.map((table) => table.name));
        if (snapshot.tables.length !== names.size || new Set(snapshot.tables.map((table) => table.name)).size !== names.size || snapshot.tables.some((table) => !names.has(table.name) || !Array.isArray(table.rows))) fail("The saved database table inventory differs from the isolated schema.", 409);
        for (const table of snapshot.tables) { const expected = backup.manifest.tables.find((item) => item.name === table.name); if (!expected || expected.count !== table.rows.length || expected.sha256 !== rowsHash(table.rows)) fail("A saved table does not match its backup manifest.", 409); }
        await target.client.query("BEGIN");
        try {
          await target.client.query("SET LOCAL session_replication_role='replica'");
          for (const table of snapshot.tables) {
            const columns = target.schema.tables.find((item) => item.name === table.name)!.columns.filter((column) => !column.generated).map((column) => identifier(column.name));
            for (const row of table.rows) await target.client.query(`INSERT INTO ${identifier(table.name)} (${columns.join(",")}) OVERRIDING SYSTEM VALUE SELECT ${columns.map((column) => `restored.${column}`).join(",")} FROM json_populate_record(NULL::${identifier(table.name)},$1::json) restored`, [row]);
          }
          for (const relation of target.schema.relationships) if ((await relationshipFacts(target.client, relation)).orphaned) fail("The restored database contains an orphaned relationship; no restore was committed.", 409);
          await resetSequences(target.client);
          await target.client.query("INSERT INTO restore_isolation(id,workspace_id,backup_id,created_at) VALUES(1,$1,$2,now())", [wid, backup.manifest.backupId]);
          await target.client.query("COMMIT");
        } catch {
          await target.client.query("ROLLBACK").catch(() => {});
          return record(actor, wid, backup, {
            outcome: "failed", ranAt: started, completedAt: now(),
            counts: { expectedTables: backup.manifest.tables.length, checkedTables: 0, expectedRecords: backup.manifest.tables.reduce((sum, table) => sum + table.count, 0), actualRecords: 0 },
            relationships: { expected: backup.manifest.relationships.length, checked: 0, matchedEdges: 0 },
            assets: { expectedVersions: backup.manifest.artworkVersionCount, actualVersions: 0, expectedFiles: backup.manifest.files.length, matchedFiles: 0 },
            mismatches: [{ code: "database_import_failed" }],
          });
        }
        await mkdir(join(root, "assets"), { mode: 0o700 });
        for (const file of backup.manifest.files) {
          try { const bytes = await readRestoreAsset(backup.root, file.id, ARTWORK_MAX_BYTES); if (bytes.length === file.byteSize && restoreHash(bytes) === file.sha256) await privateWrite(assetPath(root, file.id), bytes); } catch { /* The comparison records each missing/corrupt exact version. */ }
        }
        await privateWrite(join(root, "restore-index.json"), JSON.stringify({ backupId: backup.manifest.backupId, workspaceId: wid, manifestSha256: backup.manifestSha256 }));
        const result = await compare(target.client, backup, root, started); return record(actor, wid, backup, result);
      } finally { target.client.release(); await target.pool.end(); }
    },
    async verify(actor: WorkspaceActor, wid: string, input: { directory: string; targetDatabaseUrl: string; targetStorageDirectory: string }) {
      const started = now(), backup = await savedBackup(actor, wid, input.directory), target = await checkedTarget(actor, wid, backup, input.targetDatabaseUrl);
      try {
        const root = await existingPrivateDirectory(input.targetStorageDirectory);
        if (within(backup.root, root) || within(root, backup.root)) fail("The verification target must be separate from the saved backup.", 409);
        const index = JSON.parse((await privateRead(root, "restore-index.json", 4096)).toString("utf8")) as { backupId?: string; workspaceId?: string; manifestSha256?: string };
        if (index.backupId !== backup.manifest.backupId || index.workspaceId !== wid || index.manifestSha256 !== backup.manifestSha256) fail("This private storage directory was not restored from the selected saved manifest.", 409);
        return record(actor, wid, backup, await compare(target.client, backup, root, started));
      } finally { target.client.release(); await target.pool.end(); }
    },
  };
}
