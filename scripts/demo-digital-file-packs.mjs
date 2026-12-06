import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/digital-file-pack-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:digital-file-packs from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    const { digitalPackJourneyFixture, executeDigitalPackJourney } = await import("../tests/helpers/digital-file-pack-journey.ts");
    console.log("Preparing isolated PP049 data with fixture providers; no buyer message, real supplier order or charge can be created.");
    fixture = await digitalPackJourneyFixture(); const { report } = await executeDigitalPackJourney(fixture); console.log(JSON.stringify(report, null, 2));
    console.log("Original and replacement packs, late receipts and replay-safe mixed fulfilment passed.");
  } catch { console.error("The isolated digital pack fixture failed. Run tests/digital-file-packs.integration.test.ts for diagnostics; private provider payloads are omitted."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable digital pack data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Digital pack fixture cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
