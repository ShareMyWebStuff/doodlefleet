import "server-only";

import { getDatabase } from "@/lib/db";
import { createR2ArtworkStorage } from "@/lib/artwork/storage";
import { createSupplierService } from "@/lib/suppliers/service";
import { createSupplierPhotoService } from "@/lib/suppliers/photos";

export function getSupplierService() { return createSupplierService({ database: getDatabase() }); }
export function getSupplierPhotoService() { return createSupplierPhotoService({ database: getDatabase(), storage: createR2ArtworkStorage() }); }
