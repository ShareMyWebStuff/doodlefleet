import type { createEtsyReceiptService } from "../../lib/etsy-receipts/service";

let service: ReturnType<typeof createEtsyReceiptService> | undefined;
export function setFixtureEtsyReceiptService(value: ReturnType<typeof createEtsyReceiptService>) { service = value; }
export function getEtsyReceiptService() { if (!service) throw new Error("The local Etsy receipt fixture has not been installed."); return service; }
