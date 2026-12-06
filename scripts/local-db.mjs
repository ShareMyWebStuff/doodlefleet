import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { validateLocalDatabaseSettings } from "./local-settings.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const localEnvironment = resolve(root, ".env.local");

function localSettings() {
  if (!existsSync(localEnvironment)) {
    throw new Error("Copy .env.example to .env.local and set your local values before starting PostgreSQL.");
  }
  // Matches Next.js: existing shell variables win, then .env.local, then .env.
  config({ path: [localEnvironment, resolve(root, ".env")], quiet: true });
  validateLocalDatabaseSettings(process.env);
}

const actions = {
  up: ["up", "--detach", "--wait", "--wait-timeout", "120", "postgres"],
  down: ["stop", "postgres"],
  logs: ["logs", "--follow", "postgres"],
};

try {
  const action = process.argv[2];
  if (!Object.hasOwn(actions, action) || process.argv.length !== 3) {
    throw new Error("Usage: node scripts/local-db.mjs <up|down|logs>");
  }
  localSettings();
  const result = spawnSync("docker", [
    "compose", "--project-name", process.env.COMPOSE_PROJECT_NAME || "doodlefleet-local", "--env-file", localEnvironment,
    "--file", resolve(root, "compose.yaml"), ...actions[action],
  ], { cwd: root, env: process.env, stdio: "inherit", windowsHide: true });
  if (result.error) throw new Error("Docker could not start. Install Docker Desktop and ensure its engine is running.");
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : "Local database operation failed.");
  process.exitCode = 1;
}
