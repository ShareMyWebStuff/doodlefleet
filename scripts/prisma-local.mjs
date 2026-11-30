import { config } from "dotenv";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateLocalDatabaseSettings } from "./local-settings.mjs";

config({ path: [".env.local", ".env"], quiet: true });

try {
  validateLocalDatabaseSettings(process.env);
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--create-only") continue;
    if (args[index] === "--name" && /^[a-zA-Z0-9_-]+$/.test(args[index + 1] || "")) { index++; continue; }
    throw new Error("Supported options: --name <migration-name> and --create-only.");
  }
  const cli = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));
  const result = spawnSync(process.execPath, [cli, "migrate", "dev", "--config", "prisma7.config.ts", ...args], { stdio: "inherit", windowsHide: true });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : "Check the local DATABASE_URL and migration arguments. No database reset is performed by this script.");
  process.exitCode = 1;
}
