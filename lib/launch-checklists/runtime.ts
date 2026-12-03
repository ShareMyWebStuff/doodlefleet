import "server-only";
import { getDatabase } from "@/lib/db";
import { createLaunchChecklistService } from "@/lib/launch-checklists/service";
export function getLaunchChecklistService(){return createLaunchChecklistService({database:getDatabase()});}
