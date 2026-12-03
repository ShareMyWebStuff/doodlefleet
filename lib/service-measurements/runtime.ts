import "server-only";
import { getDatabase } from "@/lib/db";
import { createServiceMeasurementsService } from "./service";
export function getServiceMeasurementsService() { return createServiceMeasurementsService({ database: getDatabase() }); }
