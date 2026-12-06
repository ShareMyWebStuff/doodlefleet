import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
register(new URL("../tests/helpers/ebay-pilot-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:ebay-pilot from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try { const { createJourneyFixture, runEbayPilotRehearsal } = await import("../tests/helpers/ebay-pilot-journey.ts"); console.log("Preparing isolated production-ready artwork, approved listing facts and eBay fixture scenarios."); fixture = await createJourneyFixture(); const result = await runEbayPilotRehearsal(fixture, fixture.runAttempt);
    if (process.env.npm_execpath) { const { stdout } = await promisify(execFile)(process.execPath, [process.env.npm_execpath, "run", "ebay-pilot:worker", "--", "--once"], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true }); if (!stdout.includes("No sandbox or live adapter is enabled by default.")) throw new Error("The fixture-only worker smoke did not confirm its provider boundary."); }
    console.log(JSON.stringify({ ...result.report, standaloneWorkerStartup: process.env.npm_execpath ? "passed" : "not_run_direct_node_command" }, null, 2)); console.log("The shipped and cancelled fixture journeys reconcile; live pilot evidence remains outstanding. No real listing, purchase, notification, supplier order or charge was created."); }
  catch { console.error("The isolated eBay pilot rehearsal failed. Run tests/ebay-pilot.integration.test.ts for diagnostics; private provider and evidence bodies are omitted."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable eBay pilot records and private fixture bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("eBay pilot cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
