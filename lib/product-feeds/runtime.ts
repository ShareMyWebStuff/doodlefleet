import "server-only";
import { getDatabase } from "@/lib/db";
import { createProductFeedService } from "./service";
export function getProductFeedService() { return createProductFeedService({ database: getDatabase() }); }
