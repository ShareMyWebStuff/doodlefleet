import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createGovernanceService } from "./service";

export function getGovernanceService() {
  return createGovernanceService({ database: getDatabase(), storage: createR2ArtworkStorage() });
}
