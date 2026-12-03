import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { config } from "dotenv";

/** Runs the shared durable receipt and confirmed supplier-intent jobs. R2 is used only when a physical submission is processed. */
export async function main(args = process.argv.slice(2)) {
  config({ path: [".env.local", ".env"], quiet: true });
  if (args.length > 1 || args.some((argument) => argument !== "--once")) { console.error("Usage: npm run orders:worker -- [--once]"); process.exitCode = 1; return; }
  if (!process.env.DATABASE_URL) { console.error("Set DATABASE_URL before starting the orders worker."); process.exitCode = 1; return; }
  let database; let stopping = false;
  const idle = new AbortController();
  const stop = () => { stopping = true; idle.abort(); };
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  try {
    const [{ createDatabaseClient }, { getEtsyReceiptWorker }, { getSupplierOrderWorker }, { getSupplierTrackingWorker }, { getOperationalAlertWorker }] = await Promise.all([import("../lib/prisma-client.ts"), import("../lib/etsy-receipts/runtime.ts"), import("../lib/supplier-orders/runtime.ts"), import("../lib/supplier-tracking/runtime.ts"), import("../lib/operational-alerts/runtime.ts")]);
    database = createDatabaseClient(process.env.DATABASE_URL);
    const worker = getEtsyReceiptWorker({ database });
    const supplier = getSupplierOrderWorker({ database });
    const alerts = getOperationalAlertWorker({ database });
    const tracking = getSupplierTrackingWorker({ database });
    console.log("Order worker started. Supplier writes require a confirmed intent and fresh shop authority.");
    while (!stopping) {
      const result = await worker.runOnce();
      if (result.claimed) console.log("Receipt reconciliation processed persisted work. Open All orders for the saved result.");
      const submission = await supplier.runOnce();
      if (submission.claimed) console.log("Supplier intent processed. Open the private order release page for the saved outcome.");
      const shipment = await tracking.runOnce();
      if (shipment.claimed) console.log("Supplier tracking processed. Open the private order tracking page for the saved evidence.");
      await alerts.runOnce({ workspaceLimit: 10, deliveryLimit: 20 });
      if (args.includes("--once")) break;
      if (!result.claimed && !submission.claimed && !shipment.claimed && !stopping) await delay(2000, undefined, { signal: idle.signal }).catch(() => {});
    }
    console.log("Etsy receipt worker stopped; persisted checkpoints and unfinished claims remain recoverable.");
  } catch {
    console.error("The order worker could not finish a cycle. Check migrations, private storage and connection configuration; persisted references and receipt checkpoints remain saved."); process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop);
    await database?.$disconnect();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("The receipt worker stopped. Check its server configuration."); process.exitCode = 1; });
