import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../", import.meta.url));
const script = fileURLToPath(new URL("../scripts/prisma-reset-local.mjs", import.meta.url));
// No database listens at this fixture URL; only help and rejected commands run.
const environment = { ...process.env, POSTGRES_USER: "reset_test", POSTGRES_PASSWORD: "local_test", POSTGRES_DB: "reset_test", POSTGRES_PORT: "1", DATABASE_URL: "postgresql://reset_test:local_test@127.0.0.1:1/reset_test" };
function run(args: string[], changes: Record<string, string> = {}) {
  return spawnSync(process.execPath, [script, ...args], { cwd: root, env: { ...environment, ...changes }, encoding: "utf8", windowsHide: true, timeout: 30_000 });
}

test("db:reset reaches Prisma's reset help without connecting or resetting", () => {
  const result = run(["--help"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Reset your database and apply all migrations/i);
});

test("db:reset refuses a remote target even with --force", () => {
  const result = run(["--force"], { DATABASE_URL: "postgresql://reset_test:local_test@database.example.test:1/reset_test" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /must point to localhost/);
  assert.doesNotMatch(result.stderr, /Loaded Prisma config/);
});

test("db:reset refuses configuration overrides before invoking Prisma", () => {
  const result = run(["--force", "--config", "another-database.config.ts"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot be overridden/);
  assert.doesNotMatch(result.stderr, /Loaded Prisma config/);
});
