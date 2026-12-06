import type { createSupplierService } from "../../lib/suppliers/service";
import type { createSupplierPhotoService } from "../../lib/suppliers/photos";

type Service = ReturnType<typeof createSupplierService>;
type Photos = ReturnType<typeof createSupplierPhotoService>;
const holder = globalThis as typeof globalThis & { __doodlefleetSupplierFixture?: Service; __doodlefleetSupplierPhotos?: Photos };
export function setFixtureSupplierServices(service: Service, photos: Photos) { holder.__doodlefleetSupplierFixture = service; holder.__doodlefleetSupplierPhotos = photos; }
export function getSupplierService(): Service { if (!holder.__doodlefleetSupplierFixture) throw new Error("Install the supplier fixture first."); return holder.__doodlefleetSupplierFixture; }
export function getSupplierPhotoService(): Photos { if (!holder.__doodlefleetSupplierPhotos) throw new Error("Install the private supplier-photo fixture first."); return holder.__doodlefleetSupplierPhotos; }
