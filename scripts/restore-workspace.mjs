import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

/** Trusted database-operator CLI. Database credentials stay in environment,
 * never argv, status output, audit summaries or recipient handover packages. */
export async function main(args = process.argv.slice(2)) {
  config({ path: [".env.local", ".env"], quiet: true });
  const [command, ...flags] = args, options = {};
  if (!["backup", "restore", "verify", "history"].includes(command) || flags.length % 2) { console.error("Usage: npm run restore:workspace -- backup|restore|verify|history --workspace ID --actor ID [--directory ABSOLUTE_PATH] [--target-storage ABSOLUTE_PATH]"); process.exitCode = 1; return; }
  for (let index = 0; index < flags.length; index += 2) { const key = flags[index]; if (!["--workspace", "--actor", "--directory", "--target-storage"].includes(key) || options[key] || !flags[index + 1]) { console.error("Choose one supported value per restore option."); process.exitCode = 1; return; } options[key] = flags[index + 1]; }
  if (!options["--workspace"] || !options["--actor"] || command !== "history" && !options["--directory"] || ["restore", "verify"].includes(command) && (!options["--target-storage"] || !process.env.RESTORE_TARGET_DATABASE_URL)) { console.error("Supply workspace, named Owner actor and private directories. Restore/verify also require RESTORE_TARGET_DATABASE_URL for a distinct isolated local database."); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run the restore operator command from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database;
  try {
    const [{ getDatabase }, { createR2ArtworkStorage }, { createRestoreService }] = await Promise.all([import("../lib/db.ts"), import("../lib/artwork/storage.ts"), import("../lib/restore/service.ts")]);
    database = getDatabase();
    const actor = await database.user.findUnique({ where: { id: options["--actor"] }, select: { id: true, role: true, emailVerified: true, banned: true } });
    if (!actor) throw new Error("Named actor unavailable.");
    const service = createRestoreService({ database, storage: createR2ArtworkStorage() }), wid = options["--workspace"];
    if (command === "history") { const history = await service.operatorHistory(actor, wid); console.log(JSON.stringify(history)); }
    else if (command === "backup") {
      const result = await service.backup(actor, wid, { directory: resolve(options["--directory"]) });
      console.log(JSON.stringify({ backupId: result.backupId, manifestSha256: result.manifestSha256, tableCount: result.manifest.tables.length, artworkVersionCount: result.manifest.artworkVersionCount, fileCount: result.manifest.files.length }));
    } else {
      const result = await service[command](actor, wid, { directory: resolve(options["--directory"]), targetDatabaseUrl: process.env.RESTORE_TARGET_DATABASE_URL, targetStorageDirectory: resolve(options["--target-storage"]) });
      console.log(JSON.stringify(result)); if (result.outcome !== "passed") process.exitCode = 1;
    }
  } catch { console.error("The private restore operation failed or was refused. Check the selected Owner, matching migrations, private backup integrity and an empty isolated local target; credentials and private records are not printed."); process.exitCode = 1; }
  finally { await database?.$disconnect(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
