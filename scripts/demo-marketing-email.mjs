import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/marketing-email-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:marketing-email from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    const { createMarketingEmailFixture, executeMarketingEmailJourney } = await import("../tests/helpers/marketing-email-journey.ts");
    console.log("Preparing isolated merchant consent, approval, paid-order and open-proof fixtures.");
    fixture = await createMarketingEmailFixture(); const result = await executeMarketingEmailJourney(fixture);
    console.log(JSON.stringify(result.report, null, 2));
    console.log("Explicit consent, suppression before handoff, one approved message and independent proof access passed.");
  } catch {
    console.error("The isolated marketing-email journey failed. Run tests/marketing-email.integration.test.ts for diagnostics; addresses, private bodies and tokens are omitted."); process.exitCode = 1;
  } finally { await fixture?.close(); console.log("Disposable marketing-email data and private source bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Marketing-email cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
