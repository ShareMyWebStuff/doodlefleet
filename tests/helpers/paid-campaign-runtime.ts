import type { createPaidCampaignService } from "../../lib/paid-campaigns/service";
type Service = ReturnType<typeof createPaidCampaignService>;
const holder = globalThis as typeof globalThis & { __peppypressPaidCampaignFixture?: Service };
export function setFixturePaidCampaignService(service: Service) { holder.__peppypressPaidCampaignFixture = service; }
export function getPaidCampaignService(): Service { if (!holder.__peppypressPaidCampaignFixture) throw new Error("Install the isolated paid-campaign fixture first."); return holder.__peppypressPaidCampaignFixture; }
