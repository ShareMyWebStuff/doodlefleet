import "server-only";

import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createMediaPackService } from "@/lib/media-packs/service";
import { createMediaAssetService } from "@/lib/media-packs/assets";

export function getMediaPackService() { return createMediaPackService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
export function getMediaAssetService() { return createMediaAssetService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
