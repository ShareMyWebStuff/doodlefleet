import type { createSupplierFallbackService } from "../../lib/supplier-fallback/service";
let service: ReturnType<typeof createSupplierFallbackService> | null = null;
export function installSupplierFallbackFixture(value: ReturnType<typeof createSupplierFallbackService>) { service = value; }
export function getSupplierFallbackService() { if (!service) throw new Error("Install the isolated supplier fallback fixture first."); return service; }
