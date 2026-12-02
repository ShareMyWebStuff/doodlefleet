import "server-only";

import { getDatabase } from "@/lib/db";
import { createArtworkService } from "@/lib/artwork/service";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";

export function getArtworkService() {
  return createArtworkService({ database: getDatabase(), storage: createR2ArtworkStorage() });
}
