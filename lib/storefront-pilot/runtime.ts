import "server-only";
import { getDatabase } from "@/lib/db";
import { createStorefrontPilotService } from "./service";
export function getStorefrontPilotService() { return createStorefrontPilotService({ database: getDatabase() }); }
