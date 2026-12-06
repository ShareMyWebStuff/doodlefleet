import type { createPaidCampaignService } from "../../lib/paid-campaigns/service";
type Service = ReturnType<typeof createPaidCampaignService>;
const holder = globalThis as typeof globalThis & { __doodlefleetPaidCampaignFixture?: Service };
export function setFixturePaidCampaignService(service: Service) { holder.__doodlefleetPaidCampaignFixture = service; }
export function getPaidCampaignService(): Service { if (!holder.__doodlefleetPaidCampaignFixture) throw new Error("Install the isolated paid-campaign fixture first."); return holder.__doodlefleetPaidCampaignFixture; }
