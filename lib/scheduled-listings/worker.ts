import "server-only";
import { createEtsySyncWorker } from "@/lib/etsy-sync/worker";

/** The existing PP029 queue owns claims, retries and remote reconciliation.
 * Scheduling changes eligibility and adds an outbound fence, not another queue. */
export function createScheduledListingWorker(configuration: Parameters<typeof createEtsySyncWorker>[0]) {
  return createEtsySyncWorker(configuration);
}
