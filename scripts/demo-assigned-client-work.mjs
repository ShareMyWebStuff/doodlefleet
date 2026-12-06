import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:assigned-client-work -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run the fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  register(new URL("../tests/helpers/assigned-client-work-runtime-loader.mjs", import.meta.url));
  let fixture;
  try {
    console.log("Preparing three disposable merchants, two genuine Operator invitations and separate same-named task queues. External providers are disabled.");
    const { createAssignedWorkFixture, executeAssignedWorkJourney } = await import("../tests/helpers/assigned-client-work-journey.ts");
    fixture = await createAssignedWorkFixture(undefined, { proof: false });
    const { report } = await executeAssignedWorkJourney(fixture);
    console.log(JSON.stringify(report, null, 2));
    console.log("CosyHousePrints alone was completed. Filters and page were retained. Revocation removed its work and denied the stale form and original combined export; the other merchant and personal workspace remained available.");
  } catch {
    console.error("The isolated assigned client work fixture failed. Run the focused integration test for diagnostics; private task evidence, invitation links and credentials are omitted here."); process.exitCode = 1;
  } finally { await fixture?.close(); console.log("Disposable merchant records, captured email and sessions removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Fixture cleanup did not complete. Inspect the temporary PostgreSQL process."); process.exitCode = 1; });
