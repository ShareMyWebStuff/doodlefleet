import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:bulk-listings -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run the fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  register(new URL("../tests/helpers/bulk-listings-runtime-loader.mjs", import.meta.url));
  let fixture;
  try {
    const { createBulkListingFixture, executeBulkLocalJourney } = await import("../tests/helpers/bulk-listings-journey.ts");
    console.log("Preparing 24 disposable botanical drafts. All email, marketplace and supplier traffic stays in the local fixture.");
    fixture = await createBulkListingFixture();
    const result = await executeBulkLocalJourney(fixture);
    console.log(JSON.stringify({ ...result.report, authenticatedHandlerRequests: fixture.http.count(), externalProviderRequests: fixture.networkRequests() }, null, 2));
    const { executeBulkRemoteRecovery } = await import("../tests/helpers/bulk-listings-remote-fixture.ts");
    const remote = await executeBulkRemoteRecovery(fixture); console.log(JSON.stringify(remote.report, null, 2));
    console.log(JSON.stringify({ totalAuthenticatedHandlerRequests: fixture.http.count(), externalProviderRequests: fixture.networkRequests() }));
    console.log("One Etsy fixture success was preserved, a confirmed failure retried and an accepted timeout reconciled using the same child jobs.");
    console.log("The original 24 IDs remain pinned. The custom override and newer second-tab edit survived; eligible local edits completed without an Etsy write.");
  } catch { console.error("The isolated bulk listing fixture failed. Run the focused integration tests for diagnostics; private listing data and credentials are omitted here."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable listings, sessions and captured invitation emails removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Fixture cleanup did not finish. Inspect the disposable PostgreSQL process."); process.exitCode = 1; });
