import "server-only";
import { getDatabase } from "@/lib/db";
import { createBriefService } from "@/lib/workspaces/briefs";

export function getBriefService() { return createBriefService({ database: getDatabase() }); }
