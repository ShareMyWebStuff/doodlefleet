import type { createServiceWorkloadService } from "../../lib/service-workload/service";
type Service = ReturnType<typeof createServiceWorkloadService>;
const holder = globalThis as typeof globalThis & { __doodlefleetServiceWorkload?: Service };
export function installServiceWorkloadFixture(service: Service) { holder.__doodlefleetServiceWorkload = service; }
export function getServiceWorkloadService(): Service { if (!holder.__doodlefleetServiceWorkload) throw new Error("Install the isolated service-workload fixture first."); return holder.__doodlefleetServiceWorkload; }
