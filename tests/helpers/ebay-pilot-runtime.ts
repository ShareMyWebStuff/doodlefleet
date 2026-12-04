import type { createEbayPilotService } from "../../lib/ebay-pilot/service";
type Service = ReturnType<typeof createEbayPilotService>;
const holder = globalThis as typeof globalThis & { __peppypressEbayPilotService?: Service };
export function installEbayPilotFixture(service: Service) { holder.__peppypressEbayPilotService = service; }
export function getEbayPilotService(): Service { if (!holder.__peppypressEbayPilotService) throw new Error("Install the isolated eBay pilot fixture first."); return holder.__peppypressEbayPilotService; }
