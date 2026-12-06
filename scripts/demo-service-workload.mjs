import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/service-workload-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:service-workload from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    const { createServiceWorkloadFixture, executeServiceWorkloadJourney } = await import("../tests/helpers/service-workload-journey.ts");
    console.log("Preparing isolated service agreement, invoice, actual retail records and assigned work.");
    fixture = await createServiceWorkloadFixture(); const result = await executeServiceWorkloadJourney(fixture);
    const { executeServiceWorkloadCoverFixture } = await import("../tests/helpers/service-workload-cover.ts"); const cover = await executeServiceWorkloadCoverFixture(fixture, result.procedureVersion.id);
    console.log(JSON.stringify({ ...result.report, ...cover }, null, 2)); console.log("GBP100 revenue, two hours at GBP30, GBP60 internal cost, dated quality follow-up and expiring selected cover passed without changing a merchant invoice or retail sale.");
  } catch { console.error("The isolated service-workload journey failed. Run tests/service-workload.integration.test.ts for diagnostics; private evidence bodies are omitted."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable service-workload records and private fixture bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Service-workload cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
