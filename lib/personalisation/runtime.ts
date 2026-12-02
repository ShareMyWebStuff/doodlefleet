import "server-only";

import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createPersonalisationService } from "@/lib/personalisation/service";

export function getPersonalisationService() { return createPersonalisationService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
