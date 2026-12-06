import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/paid-campaign-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:paid-campaigns from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    const { createPaidCampaignFixture, executePaidCampaignJourney } = await import("../tests/helpers/paid-campaign-journey.ts"); console.log("Preparing isolated approved creative, standing terms, actual receipts and paid-pilot records.");
    fixture = await createPaidCampaignFixture(); const result = await executePaidCampaignJourney(fixture); console.log(JSON.stringify(result.report, null, 2)); console.log("GBP30 spend, GBP44 contribution, cumulative GBP52 and exact GBP75 approval passed without buying or changing an advert.");
  } catch { console.error("The isolated paid-campaign journey failed. Run tests/paid-campaigns.integration.test.ts for diagnostics; private record and evidence bodies are omitted."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable paid-campaign data and private creative bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Paid-campaign cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
