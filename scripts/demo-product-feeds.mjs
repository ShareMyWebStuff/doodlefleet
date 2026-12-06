import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/product-feed-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:product-feeds from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    const { createProductFeedFixture, executeProductFeedJourney } = await import("../tests/helpers/product-feed-journey.ts");
    console.log("Preparing three isolated approved products, public-reference evidence and a separate organic Kingfisher Pin.");
    fixture = await createProductFeedFixture(); const result = await executeProductFeedJourney(fixture);
    console.log(JSON.stringify(result.report, null, 2));
    console.log("Etsy-redirect exclusion, exact approved-item delivery and separate item/failure health passed.");
  } catch {
    console.error("The isolated product-feed journey failed. Run tests/product-feeds.integration.test.ts for diagnostics; private provider and response bodies are omitted."); process.exitCode = 1;
  } finally { await fixture?.close(); console.log("Disposable product-feed data and private source bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Product-feed cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
