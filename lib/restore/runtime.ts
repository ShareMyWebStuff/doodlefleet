import "server-only";
import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createRestoreService } from "./service";

/** Browser routes expose safe rehearsal history only. The operator CLI owns
 * backup and restore targets; filesystem paths never come from a web form. */
export function getRestoreService() {
  return createRestoreService({ database: getDatabase(), storage: createR2ArtworkStorage() });
}
