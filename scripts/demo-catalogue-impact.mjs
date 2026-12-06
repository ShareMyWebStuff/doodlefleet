import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/catalogue-impact-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:catalogue-impact from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try { const { catalogueImpactJourneyFixture, executeCatalogueImpactJourney } = await import("../tests/helpers/catalogue-impact-journey.ts"); console.log("Preparing isolated PP050 catalogue, exact template, approved media and fixture publication."); fixture = await catalogueImpactJourneyFixture(); const { report } = await executeCatalogueImpactJourney(fixture); console.log(JSON.stringify(report, null, 2)); console.log("Impact preview, idempotent regeneration and retained live media passed through authenticated application handlers."); }
  catch { console.error("The isolated catalogue-impact fixture failed. Run tests/catalogue-impact.integration.test.ts for private diagnostics; provider payloads are omitted."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable catalogue-impact data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Catalogue-impact cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
