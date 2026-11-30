import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { operatorDatabase } from "./database.mjs";

const migrationsDirectory = fileURLToPath(new URL("../migrations/", import.meta.url));

export async function runMigrations(pool, { log = console.log } = {}) {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(734829140)");
    await client.query(`CREATE TABLE IF NOT EXISTS peppypress_migrations (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const files = (await readdir(migrationsDirectory)).filter((name) => /^\d+_[\w-]+\.sql$/.test(name)).sort();
    for (const name of files) {
      const sql = (await readFile(join(migrationsDirectory, name), "utf8")).replace(/\r\n/g, "\n");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const existing = await client.query("SELECT checksum FROM peppypress_migrations WHERE name = $1", [name]);
      if (existing.rows[0]) {
        if (existing.rows[0].checksum !== checksum) throw new Error(`Applied migration ${name} changed. Restore it and add a new migration.`);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO peppypress_migrations (name, checksum) VALUES ($1, $2)", [name, checksum]);
        await client.query("COMMIT");
        log(`Applied ${name}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(734829140)").catch(() => {});
    client.release();
  }
}

async function main() {
  const pool = operatorDatabase();
  try {
    await runMigrations(pool);
    console.log("Database migrations are up to date.");
  } catch {
    console.error("Migration failed. Check database access, schema compatibility, and migration checksums; no failing migration was committed.");
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main();
}
