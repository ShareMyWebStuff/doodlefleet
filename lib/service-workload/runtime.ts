import "server-only";
import { getDatabase } from "@/lib/db";
import { createServiceWorkloadService } from "./service";
export function getServiceWorkloadService() { return createServiceWorkloadService({ database: getDatabase() }); }
