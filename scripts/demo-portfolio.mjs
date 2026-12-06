import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/portfolio-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:portfolio from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try { const { portfolioJourneyFixture, executePortfolioJourney, executePortfolioChannelJourney } = await import("../tests/helpers/portfolio-journey.ts"); console.log("Preparing private approved Kingfisher artwork and isolated portfolio evidence."); fixture = await portfolioJourneyFixture(); const journey = await executePortfolioJourney(fixture), channels = await executePortfolioChannelJourney(fixture); console.log(JSON.stringify({ ...journey.report, ...channels.report, liveVerification: false }, null, 2)); console.log("Private preview, exact merchant consent and review, dated public display, withdrawal and channel evidence passed. Saved-LIVE records are trusted local fixtures, not live provider verification."); }
  catch { console.error("The isolated portfolio fixture failed. Run tests/portfolio.integration.test.ts for private diagnostics; provider payloads are omitted."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable portfolio data and bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Portfolio fixture cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
