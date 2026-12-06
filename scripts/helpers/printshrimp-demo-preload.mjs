// Imported only by the disposable local demo child process, never by the app.
import { appendFile, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";

const key = "psk_live_" + "F".repeat(32);
const endpoint = "https://api.printshrimp.com/functions/v1/api-get-pricing?country=GB";
const stateFile = await realpath(process.env.DOODLEFLEET_SUPPLIER_DEMO_STATE_FILE ?? "").catch(() => "");
const directory = dirname(stateFile), temporary = await realpath(tmpdir());
const origin = new URL(process.env.BETTER_AUTH_URL ?? "https://invalid.example");
const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid.example/invalid");
if (!stateFile || basename(stateFile) !== "state.json" || dirname(directory).toLowerCase() !== temporary.toLowerCase() || !basename(directory).startsWith("doodlefleet-supplier-demo-") || origin.protocol !== "http:" || origin.hostname !== "127.0.0.1" || database.hostname !== "127.0.0.1" || database.pathname !== "/doodlefleet_test") throw new Error("The supplier demo preload requires its own temporary local fixture.");

const originalFetch = globalThis.fetch;
globalThis.fetch = async function supplierDemoFetch(input, init) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== "printshrimp.com" && !url.hostname.endsWith(".printshrimp.com")) return originalFetch(input, init);
  if (url.href !== endpoint || (init?.method ?? (input instanceof Request ? input.method : "GET")) !== "GET" || init?.body != null) throw new Error("The local supplier fixture blocks all writes and undocumented supplier requests.");
  let mode = "unavailable";
  try {
    const state = JSON.parse(await readFile(stateFile, "utf8"));
    if (state.purpose !== "doodlefleet-local-supplier-demo") throw new Error();
    mode = state.mode;
  } catch { /* A missing fixture never falls through to a live supplier. */ }
  const supplied = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("x-api-key");
  const status = supplied !== key || mode === "credentials-failed" ? 401 : mode === "permission-failed" ? 403 : mode === "unavailable" ? 503 : mode === "rate-limited" ? 429 : mode === "healthy" ? 200 : 503;
  await appendFile(join(directory, "probes.jsonl"), JSON.stringify({ method: "GET", endpoint: "api-get-pricing", status }) + "\n");
  if (status !== 200) return Response.json({ error: "Deliberate local fixture outcome." }, { status });
  return Response.json({ success: true, country: "United Kingdom", currency: "GBP", sizes: [] });
};
