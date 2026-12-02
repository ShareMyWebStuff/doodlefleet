import "server-only";
import { getDatabase } from "@/lib/db";
import { createPricingService } from "@/lib/pricing/service";
export function getPricingService() { return createPricingService({ database: getDatabase() }); }
