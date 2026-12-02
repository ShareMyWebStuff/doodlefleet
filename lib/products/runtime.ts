import "server-only";

import { getDatabase } from "@/lib/db";
import { createProductService } from "@/lib/products/service";

export function getProductService() { return createProductService({ database: getDatabase() }); }
