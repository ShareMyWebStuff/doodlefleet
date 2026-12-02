import "server-only";

import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createSceneService } from "@/lib/scenes/service";

export function getSceneService() { return createSceneService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
