import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createMockupService } from "@/lib/mockups/service";

export function getMockupService() { return createMockupService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
