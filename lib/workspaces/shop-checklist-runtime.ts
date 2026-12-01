import "server-only";

import { getDatabase } from "@/lib/db";
import { createShopChecklistService } from "@/lib/workspaces/shop-checklists";

export function getShopChecklistService() { return createShopChecklistService({ database: getDatabase() }); }
