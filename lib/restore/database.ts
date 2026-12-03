import "server-only";
import { createHash } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import type { RestoreRelationship } from "./policy";

export const excludedRestoreTables = new Set(["_prisma_migrations", "workspace_restore_rehearsals", "restore_isolation"]);
export const restoreHash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export function identifier(value: string) { if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/u.test(value)) throw new WorkspaceAccessError(400, "The backup contains an unsupported database identifier."); return '"' + value + '"'; }
export type RestoreSchema = { tables: { name: string; columns: { name: string; type: string; generated: string; identity: string }[] }[]; relationships: Omit<RestoreRelationship, "count">[] };
export async function databaseSchema(client: PoolClient): Promise<RestoreSchema> {
  const columns = await client.query<{ table_name: string; column_name: string; data_type: string; generated: string; identity: string }>(`SELECT c.relname table_name,a.attname column_name,format_type(a.atttypid,a.atttypmod) data_type,a.attgenerated generated,a.attidentity identity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum`);
  const tables: RestoreSchema["tables"] = [];
  for (const row of columns.rows) { if (excludedRestoreTables.has(row.table_name)) continue; let table = tables.find((item) => item.name === row.table_name); if (!table) { table = { name: row.table_name, columns: [] }; tables.push(table); } table.columns.push({ name: row.column_name, type: row.data_type, generated: row.generated, identity: row.identity }); }
  const relations = await client.query<{ name: string; table: string; referencedTable: string; columns: string[]; referencedColumns: string[]; match: string }>(`SELECT c.conname name,src.relname "table",dst.relname "referencedTable",ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(attnum,position) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum ORDER BY k.position) columns,ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(attnum,position) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.attnum ORDER BY k.position) "referencedColumns",c.confmatchtype match FROM pg_constraint c JOIN pg_class src ON src.oid=c.conrelid JOIN pg_namespace n ON n.oid=src.relnamespace JOIN pg_class dst ON dst.oid=c.confrelid WHERE c.contype='f' AND n.nspname='public' ORDER BY src.relname,c.conname`);
  return { tables, relationships: relations.rows.filter((row) => !excludedRestoreTables.has(row.table) && !excludedRestoreTables.has(row.referencedTable)) };
}
export function schemaHash(schema: RestoreSchema) { return restoreHash(JSON.stringify(schema)); }
export async function databaseFingerprint(client: PoolClient) {
  const result = await client.query(`SELECT current_database() database,COALESCE(inet_server_addr()::text,'local') address,inet_server_port() port`);
  return restoreHash(JSON.stringify(result.rows[0]));
}
export async function databaseRows(client: PoolClient, table: string) {
  const result = await client.query<{ row: string }>(`SELECT row_to_json(record)::text AS "row" FROM ${identifier(table)} record`);
  return result.rows.map((row) => row.row).sort();
}
export function rowsHash(rows: string[]) { return restoreHash(JSON.stringify(rows)); }
export async function relationshipFacts(client: PoolClient, relationship: Omit<RestoreRelationship, "count">) {
  const nonnull = relationship.columns.map((column) => `s.${identifier(column)} IS NOT NULL`).join(" AND ");
  const equal = relationship.columns.map((column, index) => `s.${identifier(column)}=t.${identifier(relationship.referencedColumns[index])}`).join(" AND ");
  const nullableViolation = relationship.match === "f" ? ` OR ((${relationship.columns.map((column) => `s.${identifier(column)} IS NULL`).join(" OR ")}) AND (${relationship.columns.map((column) => `s.${identifier(column)} IS NOT NULL`).join(" OR ")}))` : "";
  const rows = await client.query<{ count: string; orphaned: string }>(`SELECT count(*) FILTER(WHERE ${nonnull})::text count,count(*) FILTER(WHERE ((${nonnull}) AND NOT EXISTS(SELECT 1 FROM ${identifier(relationship.referencedTable)} t WHERE ${equal}))${nullableViolation})::text orphaned FROM ${identifier(relationship.table)} s`);
  return { count: Number(rows.rows[0].count), orphaned: Number(rows.rows[0].orphaned) };
}
export function isolatedTargetPool(url: string) {
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new WorkspaceAccessError(400, "Use an explicit isolated local PostgreSQL target."); }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) || !parsed.pathname.slice(1) || parsed.searchParams.has("host")) throw new WorkspaceAccessError(400, "Restore rehearsals require a dedicated local PostgreSQL target, never a remote business database.");
  return new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 10_000 });
}
export async function resetSequences(client: PoolClient) {
  const sequences = await client.query<{ sequence_name: string; table_name: string; column_name: string }>(`SELECT seq.relname sequence_name,t.relname table_name,a.attname column_name FROM pg_class seq JOIN pg_namespace n ON n.oid=seq.relnamespace JOIN pg_depend d ON d.objid=seq.oid AND d.deptype IN('a','i') JOIN pg_class t ON t.oid=d.refobjid JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=d.refobjsubid WHERE seq.relkind='S' AND n.nspname='public'`);
  for (const row of sequences.rows) { if (excludedRestoreTables.has(row.table_name)) continue; await client.query(`SELECT setval($1::regclass,COALESCE((SELECT max(${identifier(row.column_name)}) FROM ${identifier(row.table_name)}),1),EXISTS(SELECT 1 FROM ${identifier(row.table_name)}))`, [`public.${identifier(row.sequence_name)}`]); }
}
