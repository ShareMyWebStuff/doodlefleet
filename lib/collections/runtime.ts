import "server-only";
import { getDatabase } from "@/lib/db";
import { createCollectionService } from "@/lib/collections/service";
export function getCollectionService() { return createCollectionService({ database: getDatabase() }); }
