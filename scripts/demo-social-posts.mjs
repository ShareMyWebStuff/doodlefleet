import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
register(new URL("../tests/helpers/social-post-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:social-posts from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    const { createSocialPostFixture, executeSocialPostJourney } = await import("../tests/helpers/social-post-journey.ts");
    console.log("Preparing isolated approved Kingfisher posts, private creative and explicit account grants.");
    fixture = await createSocialPostFixture(); const result = await executeSocialPostJourney(fixture);
    console.log(JSON.stringify(result.report, null, 2));
    console.log("Manual pack confirmation, original-post recovery, one response task and zero/unavailable click evidence passed.");
  } catch {
    console.error("The isolated social-post journey failed. Run tests/social-posts.integration.test.ts for diagnostics; private provider and response bodies are omitted."); process.exitCode = 1;
  } finally { await fixture?.close(); console.log("Disposable social-post data and private bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Social-post cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
