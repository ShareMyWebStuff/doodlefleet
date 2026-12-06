import { createRequire, register } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Fixture-only PP045 route-handler rehearsal. No real orders, provider writes,
 * charges or buyer messages. Output is a safe, allowlisted evidence report. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:pilot-rehearsal -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run the rehearsal from the DoodleFleet repository root."); process.exitCode = 1; return; }
  register(new URL("../tests/helpers/pilot-rehearsal-runtime-loader.mjs", import.meta.url));
  let fixture;
  try {
    console.log("PP045 Rehearsal: disposable PostgreSQL and private fixture storage. Live providers are disabled.");
    const { createPilotRehearsal, executePilotRehearsal } = await import("../tests/helpers/pilot-rehearsal.ts");
    fixture = await createPilotRehearsal();
    const { report } = await executePilotRehearsal(fixture);
    const evidence = { generatedAt: new Date().toISOString(), environment: { node: process.version, next: createRequire(import.meta.url)("next/package.json").version, platform: process.platform, architecture: process.arch, entryPoints: "Production HTTP route handlers with verified Better Auth fixture sessions", database: "Disposable embedded PostgreSQL", storage: "Private in-memory fixture adapter", providers: "Local Etsy and PrintShrimp fixtures; live fetch disabled" }, ...report };
    const json = JSON.stringify(evidence, null, 2) + "\n";
    if (args.includes("--smoke")) { const target = fileURLToPath(new URL("../docs/verification/pp045-rehearsal-results.json", import.meta.url)); await mkdir(dirname(target), { recursive: true }); await writeFile(target, json, "utf8"); }
    console.log(json);
    console.log("Both rehearsal journeys and all four recovery scenarios passed. Live pilot sign-off remains outstanding.");
  } catch {
    console.error("The isolated PP045 rehearsal failed. Run the pilot-rehearsal integration test for field-specific diagnostics; private buyer information, credentials and file URLs are omitted here."); process.exitCode = 1;
  } finally { await fixture?.close(); console.log("Disposable rehearsal database and storage removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Rehearsal cleanup did not finish. Inspect the temporary local PostgreSQL process."); process.exitCode = 1; });
