import type { createOrderReadinessService } from "../../lib/order-readiness/service";

let service: ReturnType<typeof createOrderReadinessService> | undefined;
export function setFixtureOrderReadinessService(value: ReturnType<typeof createOrderReadinessService>) { service = value; }
export function getOrderReadinessService() { if (!service) throw new Error("The local order readiness fixture has not been installed."); return service; }
