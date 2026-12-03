import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createHandoverService } from "./service";

export function getHandoverService() {
  return createHandoverService({ database: getDatabase(), storage: createR2ArtworkStorage() });
}
