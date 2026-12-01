import "server-only";

import { getDatabase } from "@/lib/db";
import { createShopSetupService } from "@/lib/workspaces/shop-setup";

export function getShopSetupService() { return createShopSetupService({ database: getDatabase() }); }
