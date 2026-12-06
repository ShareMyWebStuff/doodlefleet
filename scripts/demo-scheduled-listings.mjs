import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

register(new URL("../tests/helpers/scheduled-listings-runtime-loader.mjs", import.meta.url));

export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:scheduled-listings from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    const { scheduledListingJourneyFixture, executeScheduledListingJourney } = await import("../tests/helpers/scheduled-listings-journey.ts");
    console.log("Preparing isolated PP048 data with fixture Etsy transport. No live listing or supplier order can be changed.");
    fixture = await scheduledListingJourneyFixture(); const { report } = await executeScheduledListingJourney(fixture);
    console.log(JSON.stringify(report, null, 2));
    console.log("Scheduled update, late execution, rescheduling and cancellation passed through the normal authenticated handlers.");
  } catch {
    console.error("The isolated scheduling fixture failed. Run tests/scheduled-listings.integration.test.ts for diagnostics; provider payloads and credentials are not printed.");
    process.exitCode = 1;
  } finally { await fixture?.close(); console.log("Disposable scheduling data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Scheduling fixture cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
