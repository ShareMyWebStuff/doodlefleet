import "server-only";
import { getDatabase } from "@/lib/db";
import { createPaidCampaignService } from "./service";
export function getPaidCampaignService() { return createPaidCampaignService({ database: getDatabase() }); }
