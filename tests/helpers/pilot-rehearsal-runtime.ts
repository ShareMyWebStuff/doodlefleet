import type { createListingLibraryService } from "../../lib/listings/service";
import type { createListingPublicationService } from "../../lib/listing-publication/service";
import type { createEtsyPublishingService } from "../../lib/etsy-publishing/service";
import type { createEtsyReceiptService } from "../../lib/etsy-receipts/service";
import type { createOrderReadinessService } from "../../lib/order-readiness/service";
import type { createBuyerProofService } from "../../lib/buyer-proofs/service";
import type { createSupplierOrderService } from "../../lib/supplier-orders/service";
import type { createSupplierTrackingService } from "../../lib/supplier-tracking/service";
import type { createOrderCancellationService } from "../../lib/order-cancellations/service";
import type { createTransactionService } from "../../lib/transactions/service";
import type { createLaunchChecklistService } from "../../lib/launch-checklists/service";
import type { createPilotRunService } from "../../lib/pilot-runs/service";

type Services = {
  listings: ReturnType<typeof createListingLibraryService>;
  publication: ReturnType<typeof createListingPublicationService>;
  publishing: ReturnType<typeof createEtsyPublishingService>;
  receipts: ReturnType<typeof createEtsyReceiptService>;
  readiness: ReturnType<typeof createOrderReadinessService>;
  proofs: ReturnType<typeof createBuyerProofService>;
  supplier: ReturnType<typeof createSupplierOrderService>;
  tracking: ReturnType<typeof createSupplierTrackingService>;
  cancellations: ReturnType<typeof createOrderCancellationService>;
  transactions: ReturnType<typeof createTransactionService>;
  launch: ReturnType<typeof createLaunchChecklistService>;
  runs: ReturnType<typeof createPilotRunService>;
};
const services: Partial<Services> = {};
export function installPilotRehearsalServices(value: Partial<Services>) { Object.assign(services, value); }
function required<K extends keyof Services>(key: K): Services[K] { const service = services[key]; if (!service) throw new Error("Install the isolated PP045 " + key + " fixture first."); return service; }
export const getListingLibraryService = () => required("listings");
export const getListingPublicationService = () => required("publication");
export const getEtsyPublishingService = () => required("publishing");
export const getEtsyReceiptService = () => required("receipts");
export const getOrderReadinessService = () => required("readiness");
export const getBuyerProofService = () => required("proofs");
export const getSupplierOrderService = () => required("supplier");
export const getSupplierTrackingService = () => required("tracking");
export const getOrderCancellationService = () => required("cancellations");
export const getTransactionService = () => required("transactions");
export const getLaunchChecklistService = () => required("launch");
export const getPilotRunService = () => required("runs");
