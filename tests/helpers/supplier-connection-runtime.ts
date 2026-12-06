import type { createSupplierConnectionService } from "../../lib/supplier-connections/service";

type Service = ReturnType<typeof createSupplierConnectionService>;
const holder = globalThis as typeof globalThis & { __doodlefleetSupplierConnectionFixture?: Service };
export function setFixtureSupplierConnectionService(service: Service) { holder.__doodlefleetSupplierConnectionFixture = service; }
export function getSupplierConnectionService(): Service {
  if (!holder.__doodlefleetSupplierConnectionFixture) throw new Error("Install the isolated supplier connection fixture first.");
  return holder.__doodlefleetSupplierConnectionFixture;
}
