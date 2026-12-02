import type { createSupplierConnectionService } from "../../lib/supplier-connections/service";

type Service = ReturnType<typeof createSupplierConnectionService>;
const holder = globalThis as typeof globalThis & { __peppypressSupplierConnectionFixture?: Service };
export function setFixtureSupplierConnectionService(service: Service) { holder.__peppypressSupplierConnectionFixture = service; }
export function getSupplierConnectionService(): Service {
  if (!holder.__peppypressSupplierConnectionFixture) throw new Error("Install the isolated supplier connection fixture first.");
  return holder.__peppypressSupplierConnectionFixture;
}
