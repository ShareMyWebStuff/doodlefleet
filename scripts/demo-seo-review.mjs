import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:seo-review -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run the fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  register(new URL("../tests/helpers/seo-review-runtime-loader.mjs", import.meta.url));
  let fixture;
  try {
    const { createSeoReviewFixture, executeSeoJourney, executeSeoValidationRecovery } = await import("../tests/helpers/seo-review-journey.ts");
    console.log("Preparing an unframed Kingfisher listing with approved artwork, catalogue, media, prices and an accepted brand brief. All provider traffic stays in the fixture.");
    fixture = await createSeoReviewFixture();
    const accepted = await executeSeoJourney(fixture), recovery = await executeSeoValidationRecovery(fixture);
    console.log(JSON.stringify({ ...accepted.report, ...recovery.report, provider: "fixture", providerRequests: fixture.provider.calls(), authenticatedHandlerRequests: fixture.http.count(), externalProviderRequests: fixture.externalRequests() }, null, 2));
    console.log("Only the edited title was saved. Discarded tags, failed generation and retry left other draft fields intact. Unsupported frame wording and a channel-invalid tag were shown and cleared by a new review.");
  } catch { console.error("The isolated SEO review fixture failed. Run the focused integration tests for diagnostics; listing content, credentials and provider payloads are omitted here."); process.exitCode = 1; }
  finally { await fixture?.close(); console.log("Disposable listing records, private bytes, sessions and captured invitation emails removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Fixture cleanup did not finish. Inspect the disposable PostgreSQL process."); process.exitCode = 1; });
