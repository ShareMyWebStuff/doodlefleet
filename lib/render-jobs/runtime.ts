import "server-only";

import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createRenderJobService } from "@/lib/render-jobs/service";

export function getRenderJobService() {
  return createRenderJobService({ database: getDatabase(), storage: createR2ArtworkStorage() });
}
