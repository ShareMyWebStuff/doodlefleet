import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

register(new URL("../tests/helpers/brand-guide-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:brand-guides from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    const { brandGuideJourneyFixture, executeBrandGuideJourney } = await import("../tests/helpers/brand-guide-journey.ts");
    console.log("Preparing isolated CosyHousePrints brand assets and a normal Kingfisher listing.");
    fixture = await brandGuideJourneyFixture(); const journey = await executeBrandGuideJourney(fixture);
    console.log(JSON.stringify(journey.report, null, 2));
    console.log("Exact guide publication, original logo retrieval, listing approval history and one selected draft review passed.");
  } catch {
    console.error("The isolated brand-guide journey failed. Run tests/brand-guides.integration.test.ts for diagnostics; private response bodies are omitted."); process.exitCode = 1;
  } finally { await fixture?.close(); console.log("Disposable brand-guide data and bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Brand-guide cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
