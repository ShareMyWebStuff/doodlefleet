import "server-only";
import { getDatabase } from "@/lib/db";
import { createPerformanceReviewService } from "./service";
export function getPerformanceReviewService() { return createPerformanceReviewService({ database: getDatabase() }); }
