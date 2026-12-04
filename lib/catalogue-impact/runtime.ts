import "server-only";
import { getDatabase } from "@/lib/db";
import { createCatalogueImpactService } from "./service";
export function getCatalogueImpactService() { return createCatalogueImpactService({ database: getDatabase() }); }
