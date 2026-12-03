import "server-only";
import { createOperationalAlertService } from "./service";

/** The alert worker only observes source workflows and sends opted-in notices.
 * It never retries a render/provider write or clears an order hold. */
export function createOperationalAlertWorker(configuration: Parameters<typeof createOperationalAlertService>[0]) {
  const service = createOperationalAlertService(configuration);
  return { runOnce: service.runOnce };
}
