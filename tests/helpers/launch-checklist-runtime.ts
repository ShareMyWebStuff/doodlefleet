import type { createLaunchChecklistService } from "../../lib/launch-checklists/service";

let service: ReturnType<typeof createLaunchChecklistService> | undefined;
export function setFixtureLaunchChecklistService(value: ReturnType<typeof createLaunchChecklistService>) { service = value; }
export function getLaunchChecklistService() { if (!service) throw new Error("The private launch checklist fixture has not been installed."); return service; }
