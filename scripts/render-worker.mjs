import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { config } from "dotenv";

export async function main() {
  config({ path: [".env.local", ".env"], quiet: true });
  const args = process.argv.slice(2);
  if (args.some((argument) => argument !== "--once") || args.length > 1) {
    console.error("Usage: npm run render:worker -- [--once]"); process.exitCode = 1; return;
  }
  const concurrency = Number(process.env.RENDER_WORKER_CONCURRENCY ?? 1);
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 4 || !process.env.DATABASE_URL) {
    console.error("Set DATABASE_URL and RENDER_WORKER_CONCURRENCY to an integer from 1 to 4."); process.exitCode = 1; return;
  }
  let database; let stopping = false;
  const idle = new AbortController();
  const stop = () => { stopping = true; idle.abort(); };
  process.once("SIGINT", stop); process.once("SIGTERM", stop);
  try {
    const [{ createDatabaseClient }, { createR2ArtworkStorage }, { readArtworkConfiguration, assertArtworkConfigured }, { configurePreviewRenderer }, { createRenderWorker }, { getEtsyPublishingWorker }, { getEtsySyncWorker }, { getEtsyReceiptWorker }, { getBuyerProofService }, { getOperationalAlertWorker }, { createSocialPublicationWorker }, { configuredSocialPublicationProviders }, { createProductFeedWorker }, { configuredProductFeedProviders }, { getMarketingEmailWorker }, { createEbayPilotWorker }, { configuredEbayPilotProviders }] = await Promise.all([
      import("../lib/prisma-client.ts"), import("../lib/artwork/storage.ts"), import("../lib/artwork/config.ts"), import("../lib/render-jobs/renderer.ts"), import("../lib/render-jobs/worker.ts"), import("../lib/etsy-publishing/runtime.ts"), import("../lib/etsy-sync/runtime.ts"), import("../lib/etsy-receipts/runtime.ts"), import("../lib/buyer-proofs/runtime.ts"), import("../lib/operational-alerts/runtime.ts"), import("../lib/social-posts/worker.ts"), import("../lib/social-posts/provider.ts"), import("../lib/product-feeds/worker.ts"), import("../lib/product-feeds/provider.ts"), import("../lib/marketing-email/runtime.ts"), import("../lib/ebay-pilot/worker.ts"), import("../lib/ebay-pilot/provider.ts"),
    ]);
    const storageConfiguration = readArtworkConfiguration(); assertArtworkConfigured(storageConfiguration);
    database = createDatabaseClient(process.env.DATABASE_URL);
    configurePreviewRenderer();
    const storage = createR2ArtworkStorage(storageConfiguration);
    const worker = createRenderWorker({ database, storage, concurrency });
    const publishing = getEtsyPublishingWorker({ database, storage });
    const syncing = getEtsySyncWorker({ database });
    const receipts = getEtsyReceiptWorker({ database });
    const alerts = getOperationalAlertWorker({ database });
    const proofs = getBuyerProofService({ database, storage });
    const social = createSocialPublicationWorker({ database, storage, providers: configuredSocialPublicationProviders() });
    const feeds = createProductFeedWorker({ database, providers: configuredProductFeedProviders() });
    const marketing = getMarketingEmailWorker({ database });
    const ebay = createEbayPilotWorker({ database, providers: configuredEbayPilotProviders() });
    console.log(`Image render worker started with concurrency ${concurrency}.`);
    while (!stopping) {
      const result = await worker.runOnce();
      if (result.claimed) console.log(`Render items processed: ${result.completed} completed, ${result.failed} failed, ${result.queued} awaiting retry, ${result.lost} superseded claims.`);
      const publication = await publishing.runOnce();
      if (publication.claimed) console.log("Etsy publishing cycle processed persisted work. Open the private publishing queue for its saved outcome.");
      const socialPosts = await social.runOnce();
      if (socialPosts.claimed) console.log("Organic social publication cycle processed persisted work. Open Content calendar for its confirmed outcome or reconciliation action.");
      const productFeeds = await feeds.runOnce();
      if (productFeeds.claimed) console.log("Product feed cycle processed persisted work. Open Product feeds for delivery outcomes and separate item health checks.");
      const marketingEmails = await marketing.runOnce();
      if (marketingEmails.claimed) console.log("Marketing email cycle processed persisted recipient work. Open Email marketing for accepted, skipped, failed or uncertain outcomes.");
      const ebayPilot = await ebay.runOnce();
      if (ebayPilot.claimed) console.log("eBay pilot cycle processed persisted work. Open the selected shop's pilot for confirmed evidence or reconciliation.");
      const sync = await syncing.runOnce();
      if (sync.claimed) console.log("Etsy sync cycle processed reviewed fields and due scheduled updates. Open the publishing queue or Sync conflicts for the saved outcomes.");
      const receipt = await receipts.runOnce();
      if (receipt.claimed) console.log("Etsy receipt reconciliation processed persisted work. Open All orders for the saved outcome.");
      const reminder = await proofs.processReminders();
      if (reminder.sent || reminder.suppressed || reminder.failed) console.log("Buyer proof reminders processed. Open the private Proof queue for the retained delivery outcome.");
      await alerts.runOnce({ workspaceLimit: 10, deliveryLimit: 20 });
      if (args.includes("--once")) break;
      if (!result.claimed && !publication.claimed && !socialPosts.claimed && !productFeeds.claimed && !marketingEmails.claimed && !ebayPilot.claimed && !sync.claimed && !receipt.claimed && !reminder.sent && !reminder.suppressed && !stopping) await delay(2000, undefined, { signal: idle.signal }).catch(() => {});
    }
    console.log("Image render worker stopped; unfinished claims can recover after their lease expires.");
  } catch {
    // Database/provider exceptions can contain URLs, credentials or private
    // record values. Operational diagnostics deliberately expose no raw error.
    console.error("Artwork worker could not complete a polling cycle. Check database migrations and private storage configuration; persisted work remains recoverable.");
    process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop);
    await database?.$disconnect();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch(() => { console.error("Artwork worker stopped. Check its server configuration."); process.exitCode = 1; });
}
