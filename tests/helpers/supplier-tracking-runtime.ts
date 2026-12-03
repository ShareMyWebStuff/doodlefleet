import type { createSupplierTrackingService } from "../../lib/supplier-tracking/service";

let service: ReturnType<typeof createSupplierTrackingService> | null = null;
export function setFixtureSupplierTracking(value: NonNullable<typeof service>) { service = value; }
export function getSupplierTrackingService() { if (!service) throw new Error("Install the local supplier tracking fixture."); return service; }
