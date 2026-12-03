import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { config } from "dotenv";

/** Runs the shared durable receipt jobs without requiring image/R2 configuration. */
export async function main(args = process.argv.slice(2)) {
  config({ path: [".env.local", ".env"], quiet: true });
  if (args.length > 1 || args.some((argument) => argument !== "--once")) { console.error("Usage: npm run orders:worker -- [--once]"); process.exitCode = 1; return; }
  if (!process.env.DATABASE_URL) { console.error("Set DATABASE_URL before starting the orders worker."); process.exitCode = 1; return; }
  let database; let stopping = false;
  const idle = new AbortController();
  const stop = () => { stopping = true; idle.abort(); };
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  try {
    const [{ createDatabaseClient }, { getEtsyReceiptWorker }] = await Promise.all([import("../lib/prisma-client.ts"), import("../lib/etsy-receipts/runtime.ts")]);
    database = createDatabaseClient(process.env.DATABASE_URL);
    const worker = getEtsyReceiptWorker({ database });
    console.log("Etsy receipt worker started. Reads are scoped to currently authorised shops.");
    while (!stopping) {
      const result = await worker.runOnce();
      if (result.claimed) console.log("Receipt reconciliation processed persisted work. Open All orders for the saved result.");
      if (args.includes("--once")) break;
      if (!result.claimed && !stopping) await delay(2000, undefined, { signal: idle.signal }).catch(() => {});
    }
    console.log("Etsy receipt worker stopped; persisted checkpoints and unfinished claims remain recoverable.");
  } catch {
    console.error("The receipt worker could not finish a cycle. Check migrations and Etsy app configuration; receipt evidence and checkpoints remain saved."); process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop);
    await database?.$disconnect();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("The receipt worker stopped. Check its server configuration."); process.exitCode = 1; });
