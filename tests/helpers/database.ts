import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import EmbeddedPostgres from "embedded-postgres";
import { Pool } from "pg";
import { createDatabaseClient } from "../../lib/prisma-client";

const execFileAsync = promisify(execFile);

async function availableLocalPort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test port allocated.");
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

/** Always creates its own local cluster; never reads DATABASE_URL or touches Railway. */
export async function createTestDatabase() {
  const directory = await mkdtemp(join(tmpdir(), "peppypress-test-"));
  const port = await availableLocalPort();
  const password = randomBytes(24).toString("hex");
  const databaseName = "peppypress_test";
  const connectionString = `postgresql://postgres:${password}@127.0.0.1:${port}/${databaseName}`;
  const cluster = new EmbeddedPostgres({
    databaseDir: directory,
    user: "postgres",
    password,
    port,
    persistent: true,
    // Windows otherwise chooses WIN1252; match the application's UTF-8 DB.
    initdbFlags: ["--encoding=UTF8"],
    postgresFlags: ["-h", "127.0.0.1"],
    onLog: () => {},
    onError: () => {},
  });
  const pool = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 10_000 });
  const prisma = createDatabaseClient(connectionString);
  let closed = false;

  async function migrate() {
    // Credentials stay in the child environment, never argv. This URL is always
    // for the dedicated local test cluster constructed above.
    await execFileAsync(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy", "--config", "prisma7.config.ts"], {
      cwd: resolve("."),
      env: { ...process.env, DATABASE_URL: connectionString },
      windowsHide: true,
    });
  }

  async function close() {
    if (closed) return;
    closed = true;
    await prisma.$disconnect();
    await pool.end();
    const stopped = cluster.stop();
    if (process.platform === "win32") {
      // The package uses taskkill on Windows. pg_ctl also requests a graceful
      // shutdown when the test runner cannot terminate a restricted child token.
      const windowsBinaries = "@embedded-postgres/windows-x64";
      const { pg_ctl } = await import(windowsBinaries);
      await execFileAsync(pg_ctl, ["stop", "-D", directory, "-m", "fast", "-w"], { windowsHide: true }).catch(() => {});
    }
    await stopped;
    const actual = await realpath(directory);
    // Check the resolved cleanup target before recursively deleting on Windows.
    if (dirname(resolve(actual)) !== resolve(tmpdir()) || !basename(actual).startsWith("peppypress-test-")) {
      throw new Error("Refusing to remove an unexpected test database directory.");
    }
    await rm(actual, { recursive: true, force: true });
  }

  try {
    await cluster.initialise();
    await cluster.start();
    await cluster.createDatabase(databaseName);
    await migrate();
    return { prisma, pool, connectionString, migrate, close };
  } catch (error) {
    await close();
    throw error;
  }
}

export type TestDatabase = Awaited<ReturnType<typeof createTestDatabase>>;
