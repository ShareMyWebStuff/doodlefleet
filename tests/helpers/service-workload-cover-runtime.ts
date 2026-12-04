import type { createServiceCoverService } from "../../lib/service-workload/cover-service";
type Service = ReturnType<typeof createServiceCoverService>;
const holder = globalThis as typeof globalThis & { __peppypressServiceCover?: Service };
export function installServiceCoverFixture(service: Service) { holder.__peppypressServiceCover = service; }
export function getServiceCoverService(): Service { if (!holder.__peppypressServiceCover) throw new Error("Install the isolated service-cover fixture first."); return holder.__peppypressServiceCover; }
