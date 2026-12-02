import type { createSupplierService } from "../../lib/suppliers/service";
import type { createSupplierPhotoService } from "../../lib/suppliers/photos";

type Service = ReturnType<typeof createSupplierService>;
type Photos = ReturnType<typeof createSupplierPhotoService>;
const holder = globalThis as typeof globalThis & { __peppypressSupplierFixture?: Service; __peppypressSupplierPhotos?: Photos };
export function setFixtureSupplierServices(service: Service, photos: Photos) { holder.__peppypressSupplierFixture = service; holder.__peppypressSupplierPhotos = photos; }
export function getSupplierService(): Service { if (!holder.__peppypressSupplierFixture) throw new Error("Install the supplier fixture first."); return holder.__peppypressSupplierFixture; }
export function getSupplierPhotoService(): Photos { if (!holder.__peppypressSupplierPhotos) throw new Error("Install the private supplier-photo fixture first."); return holder.__peppypressSupplierPhotos; }
