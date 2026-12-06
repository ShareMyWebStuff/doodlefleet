import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

register(new URL("../tests/helpers/performance-review-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:performance-review from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    console.log("Preparing isolated monthly review evidence: agreed service plan, approved pricing, paid receipts and source charges. No real money or provider writes.");
    const { performanceReviewJourneyFixture, executePerformanceReviewJourney } = await import("../tests/helpers/performance-review-journey.ts");
    fixture = await performanceReviewJourneyFixture(); const { report } = await executePerformanceReviewJourney(fixture);
    console.log(JSON.stringify(report, null, 2)); console.log("GBP24 / 60% estimated, GBP22 / 55% actual, missing costs and immutable revised shares passed through authenticated application handlers.");
  } catch { console.error("The isolated monthly-review fixture failed. Run tests/performance-reviews.integration.test.ts for private diagnostics; source payloads and credentials are omitted."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable monthly review data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Monthly-review cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
