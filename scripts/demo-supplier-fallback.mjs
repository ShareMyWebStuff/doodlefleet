import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/supplier-fallback-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:supplier-fallback from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try { const { createJourneyFixture, runSupplierFallbackRehearsal } = await import("../tests/helpers/supplier-fallback-journey.ts"); console.log("Preparing isolated approved Kingfisher files, private samples and paid fixture receipts."); fixture = await createJourneyFixture(); const result = await runSupplierFallbackRehearsal(fixture); console.log(JSON.stringify(result.report, null, 2)); console.log("One A3 line has an explicitly approved manual fallback; its A4 sibling keeps its original route. No live supplier order, stock transfer, payment or marketplace update occurred."); }
  catch { console.error("The isolated supplier-fallback rehearsal failed. Run tests/supplier-fallback.integration.test.ts for diagnostics; private buyer, file and credential payloads are omitted."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable fallback records and private fixture files removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Supplier-fallback fixture cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
