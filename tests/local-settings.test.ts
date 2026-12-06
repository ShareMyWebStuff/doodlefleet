import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { parseEnv } from "node:util";

import { validateLocalDatabaseSettings } from "../scripts/local-settings.mjs";
import { ensureLocalEnvironment } from "../scripts/setup-local-env.mjs";

const settings = {
  POSTGRES_USER: "local_user",
  POSTGRES_PASSWORD: "local_password",
  POSTGRES_DB: "doodlefleet",
  POSTGRES_PORT: "5432",
  DATABASE_URL: "postgresql://local_user:local_password@127.0.0.1:5432/doodlefleet",
};

function withEnvironmentDirectory(check: (directory: string) => void) {
  const directory = mkdtempSync(join(tmpdir(), "doodlefleet-settings-"));
  try {
    writeFileSync(join(directory, ".env.example"), "OTHER=preserved\nBETTER_AUTH_SECRET= # fill if missing\n");
    check(directory);
  } finally {
    const actual = realpathSync(directory);
    if (dirname(actual) !== realpathSync(tmpdir()) || !basename(actual).startsWith("doodlefleet-settings-")) {
      throw new Error("Refusing to remove an unexpected test directory.");
    }
    rmSync(actual, { recursive: true, force: true });
  }
}

test("local database commands pin the Compose target and reject connection query overrides", () => {
  assert.doesNotThrow(() => validateLocalDatabaseSettings(settings));
  assert.doesNotThrow(() => validateLocalDatabaseSettings({ ...settings, DATABASE_URL: `${settings.DATABASE_URL}?schema=public` }));
  for (const query of [
    "host=remote.example", "h%6fst=remote.example", "host=%2Fother%2Fpostgres", "port=6543",
    "user=other", "password=other", "dbname=other", "database=other", "service=remote",
    "options=anything", "schema=other", "schema=public&host=remote.example",
  ]) {
    assert.throws(() => validateLocalDatabaseSettings({ ...settings, DATABASE_URL: `${settings.DATABASE_URL}?${query}` }));
  }
  for (const target of [
    "postgresql://local_user:local_password@remote.example:5432/doodlefleet",
    "postgresql://local_user:local_password@127.0.0.1:6543/doodlefleet",
    "postgresql://other:local_password@127.0.0.1:5432/doodlefleet",
    "postgresql://local_user:other@127.0.0.1:5432/doodlefleet",
    "postgresql://local_user:local_password@127.0.0.1:5432/other",
  ]) {
    assert.throws(() => validateLocalDatabaseSettings({ ...settings, DATABASE_URL: target }));
  }
});

test("environment setup preserves an existing nonempty local auth secret and every setting verbatim", () => {
  withEnvironmentDirectory((directory) => {
    const local = "OTHER=keep-exactly\nBETTER_AUTH_SECRET='existing$LOCAL_SECRET' # retain this value\n";
    writeFileSync(join(directory, ".env.local"), local);
    writeFileSync(join(directory, ".env"), "BETTER_AUTH_SECRET=another-secret\n");
    ensureLocalEnvironment(directory, { BETTER_AUTH_SECRET: "shell-secret" });
    assert.equal(readFileSync(join(directory, ".env.local"), "utf8"), local);
  });
});

test("creating local settings inherits an existing .env secret without copying or requoting it", () => {
  withEnvironmentDirectory((directory) => {
    const fallback = "ORIGINAL=original-context\nBETTER_AUTH_SECRET=previous-secret$ORIGINAL\n";
    writeFileSync(join(directory, ".env"), fallback);
    assert.equal(existsSync(join(directory, ".env.local")), false);
    ensureLocalEnvironment(directory, {});
    const local = readFileSync(join(directory, ".env.local"), "utf8");
    assert.equal(parseEnv(local).BETTER_AUTH_SECRET, undefined);
    assert.equal(parseEnv(local).OTHER, "preserved");
    assert.equal(local.includes("previous-secret"), false);
    assert.equal(readFileSync(join(directory, ".env"), "utf8"), fallback);
  });
});

test("a blank local key does not shadow a shell secret or alter other multiline values", () => {
  withEnvironmentDirectory((directory) => {
    const otherValue = "first\nBETTER_AUTH_SECRET=part of another setting\nlast";
    writeFileSync(join(directory, ".env.local"), `OTHER="${otherValue}"\nexport BETTER_AUTH_SECRET="  " # blank\n`);
    ensureLocalEnvironment(directory, { BETTER_AUTH_SECRET: "inherited-shell-secret$UNCHANGED" });
    const local = readFileSync(join(directory, ".env.local"), "utf8");
    assert.equal(parseEnv(local).BETTER_AUTH_SECRET, undefined);
    assert.equal(parseEnv(local).OTHER, otherValue);
    assert.equal(local.includes("inherited-shell-secret"), false);
  });
});

test("an inline-comment blank secret receives fresh randomness only when no inherited secret exists", () => {
  withEnvironmentDirectory((directory) => {
    ensureLocalEnvironment(directory, {});
    const local = parseEnv(readFileSync(join(directory, ".env.local"), "utf8"));
    assert.ok(local.BETTER_AUTH_SECRET);
    assert.match(local.BETTER_AUTH_SECRET, /^[A-Za-z0-9_-]{64}$/);
    assert.equal(local.OTHER, "preserved");
    const first = local.BETTER_AUTH_SECRET;
    ensureLocalEnvironment(directory, {});
    assert.equal(parseEnv(readFileSync(join(directory, ".env.local"), "utf8")).BETTER_AUTH_SECRET, first);
  });
});
