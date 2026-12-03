import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { config } from "dotenv";

/** Read source facts and deliver opted-in operational notices. This worker
 * never retries an Etsy/supplier write or changes the underlying work. */
export async function main(args = process.argv.slice(2)) {
  config({ path: [".env.local", ".env"], quiet: true });
  const interval = Number(process.env.ALERT_WORKER_INTERVAL_MS ?? 5000);
  if (args.length > 1 || args.some((argument) => argument !== "--once") || !process.env.DATABASE_URL || !Number.isSafeInteger(interval) || interval < 1000 || interval > 60_000) {
    console.error("Usage: npm run alerts:worker -- [--once]. Set DATABASE_URL and an optional ALERT_WORKER_INTERVAL_MS from 1000 to 60000."); process.exitCode = 1; return;
  }
  let database, stopping = false;
  const idle = new AbortController(), stop = () => { stopping = true; idle.abort(); };
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  try {
    const [{ createDatabaseClient }, { getOperationalAlertWorker }] = await Promise.all([import("../lib/prisma-client.ts"), import("../lib/operational-alerts/runtime.ts")]);
    database = createDatabaseClient(process.env.DATABASE_URL);
    const worker = getOperationalAlertWorker({ database });
    console.log("Operational alert worker started. Source recovery remains in its protected workflow.");
    while (!stopping) {
      await worker.runOnce({ workspaceLimit: 20, deliveryLimit: 20 });
      if (args.includes("--once")) break;
      await delay(interval, undefined, { signal: idle.signal }).catch(() => {});
    }
    console.log("Operational alert worker stopped; persisted occurrences and delivery outcomes remain available.");
  } catch {
    console.error("The operational alert worker could not finish a cycle. Check migrations and transactional email configuration; private source details are not logged."); process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop);
    await database?.$disconnect();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("The operational alert worker stopped. Check its server configuration."); process.exitCode = 1; });
