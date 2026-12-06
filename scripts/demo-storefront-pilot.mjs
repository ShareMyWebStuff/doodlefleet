import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/storefront-pilot-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:storefront-pilot from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try { const { createJourneyFixture, runStorefrontPilotRehearsal } = await import("../tests/helpers/storefront-pilot-journey.ts"); console.log("Preparing isolated approved Kingfisher variants and a real local buyer storefront."); fixture = await createJourneyFixture(); const result = await runStorefrontPilotRehearsal(fixture); console.log(JSON.stringify(result.report, null, 2)); console.log("Fixture rehearsal complete; live domain, purchase, delivery and handover evidence remain separate. No real payment, supplier order or buyer message was created."); }
  catch { console.error("The isolated storefront rehearsal failed. Run tests/storefront-pilot.integration.test.ts for diagnostics; private buyer and credential payloads are omitted."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable storefront records, captured messages and private fixture bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Storefront fixture cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
