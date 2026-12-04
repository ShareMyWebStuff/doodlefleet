import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createDigitalFilePackService } from "./service";
export function getDigitalFilePackService() { return createDigitalFilePackService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
