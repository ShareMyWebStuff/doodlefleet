import "server-only";
import { getDatabase } from "@/lib/db";
import { createAssignedClientWorkService } from "@/lib/assigned-client-work/service";

export function getAssignedClientWorkService() {
  return createAssignedClientWorkService({ database: getDatabase() });
}
