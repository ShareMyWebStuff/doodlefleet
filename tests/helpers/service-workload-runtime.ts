import type { createServiceWorkloadService } from "../../lib/service-workload/service";
type Service = ReturnType<typeof createServiceWorkloadService>;
const holder = globalThis as typeof globalThis & { __peppypressServiceWorkload?: Service };
export function installServiceWorkloadFixture(service: Service) { holder.__peppypressServiceWorkload = service; }
export function getServiceWorkloadService(): Service { if (!holder.__peppypressServiceWorkload) throw new Error("Install the isolated service-workload fixture first."); return holder.__peppypressServiceWorkload; }
