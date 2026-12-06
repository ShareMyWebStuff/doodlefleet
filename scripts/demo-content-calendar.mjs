import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

register(new URL("../tests/helpers/content-calendar-runtime-loader.mjs", import.meta.url));
export async function main(args = process.argv.slice(2)) {
  if (args.length || resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run npm run demo:content-calendar from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let fixture;
  try {
    const { contentCalendarJourneyFixture, executeContentCalendarJourney } = await import("../tests/helpers/content-calendar-journey.ts");
    console.log("Preparing an isolated approved Kingfisher gallery and fixture-confirmed Etsy listing.");
    fixture = await contentCalendarJourneyFixture(); const journey = await executeContentCalendarJourney(fixture);
    console.log(JSON.stringify(journey.report, null, 2));
    console.log("Pinterest and Instagram entries retain their own creative, copy and exact approval; both are ready locally.");
  } catch {
    console.error("The isolated content-calendar journey failed. Run tests/content-calendar.integration.test.ts for diagnostics; private response bodies are omitted."); process.exitCode = 1;
  } finally { await fixture?.close(); console.log("Disposable content-calendar data and private bytes removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Content-calendar cleanup did not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
