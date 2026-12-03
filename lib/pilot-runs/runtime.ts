import "server-only";
import { getDatabase } from "@/lib/db";
import { createPilotRunService } from "@/lib/pilot-runs/service";

export function getPilotRunService() {
  return createPilotRunService({ database: getDatabase() });
}
