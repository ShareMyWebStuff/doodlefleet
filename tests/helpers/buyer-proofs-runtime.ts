import type { createBuyerProofService } from "../../lib/buyer-proofs/service";

let service: ReturnType<typeof createBuyerProofService> | undefined;
export function setFixtureBuyerProofService(value: ReturnType<typeof createBuyerProofService>) { service = value; }
export function getBuyerProofService() { if (!service) throw new Error("The local buyer-proof fixture has not been installed."); return service; }
