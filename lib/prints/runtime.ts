import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createPrintService } from "@/lib/prints/service";

export function getPrintService() { return createPrintService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
