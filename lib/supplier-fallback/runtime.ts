import "server-only";
import { getDatabase } from "@/lib/db";
import { createSupplierFallbackService } from "./service";
export function getSupplierFallbackService() { return createSupplierFallbackService({ database: getDatabase() }); }
