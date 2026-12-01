import "server-only";
import { getDatabase } from "@/lib/db";
import { createServicePlanService } from "@/lib/service-plans/service";

export function getServicePlanService() { return createServicePlanService({ database: getDatabase() }); }
