import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { config } from "dotenv";

export async function main() {
  config({ path: [".env.local", ".env"], quiet: true });
  const args = process.argv.slice(2);
  if (args.some(value => value !== "--once") || args.length > 1 || !process.env.DATABASE_URL) { console.error("Set DATABASE_URL. Usage: npm run ebay-pilot:worker -- [--once]"); process.exitCode = 1; return; }
  let database, stopping = false; const idle = new AbortController(), stop = () => { stopping = true; idle.abort(); };
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  try {
    const [{ createDatabaseClient }, { createEbayPilotWorker }, { configuredEbayPilotProviders }] = await Promise.all([import("../lib/prisma-client.ts"), import("../lib/ebay-pilot/worker.ts"), import("../lib/ebay-pilot/provider.ts")]);
    database = createDatabaseClient(process.env.DATABASE_URL);
    const providers = configuredEbayPilotProviders(), worker = createEbayPilotWorker({ database, providers });
    console.log("eBay pilot worker started. No sandbox or live adapter is enabled by default.");
    while (!stopping) { const result = await worker.runOnce(); if (result.claimed) console.log("eBay pilot cycle processed persisted work. Open the selected shop's pilot for its confirmed outcome or reconciliation action."); if (args.includes("--once")) break; if (!result.claimed) await delay(2000, undefined, { signal: idle.signal }).catch(() => {}); }
  } catch { console.error("The eBay pilot worker could not complete a cycle. Check its server configuration and migrations; saved intents remain recoverable."); process.exitCode = 1; }
  finally { process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop); await database?.$disconnect(); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("The eBay pilot worker stopped. Check server configuration."); process.exitCode = 1; });
