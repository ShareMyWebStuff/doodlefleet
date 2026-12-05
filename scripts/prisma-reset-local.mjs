import { config } from "dotenv";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateLocalDatabaseSettings } from "./local-settings.mjs";

const root = new URL("../", import.meta.url);
config({ path: [fileURLToPath(new URL(".env.local", root)), fileURLToPath(new URL(".env", root))], quiet: true });

try {
  validateLocalDatabaseSettings(process.env);
  const args = process.argv.slice(2);
  if (args.some(arg => !["--force", "--help"].includes(arg))) {
    throw new Error("Supported reset options: --force and --help. The configured local database and migration path cannot be overridden.");
  }
  const cli = fileURLToPath(new URL("node_modules/prisma/build/index.js", root));
  const result = spawnSync(process.execPath, [cli, "migrate", "reset", "--config", fileURLToPath(new URL("prisma7.config.ts", root)), ...args], {
    cwd: fileURLToPath(root), stdio: "inherit", windowsHide: true,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : "Check the local database settings. The reset command could not run.");
  process.exitCode = 1;
}
