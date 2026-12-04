import "server-only";
import { getDatabase } from "@/lib/db";
import { createEbayPilotService } from "./service";
import { configuredEbayPilotProviders } from "./provider";
export function getEbayPilotService() { return createEbayPilotService({ database: getDatabase(), providers: configuredEbayPilotProviders() }); }
