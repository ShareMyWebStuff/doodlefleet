import "server-only";
import { getDatabase } from "@/lib/db";
import { createServiceCoverService } from "./cover-service";
export const getServiceCoverService = () => createServiceCoverService({ database: getDatabase() });
